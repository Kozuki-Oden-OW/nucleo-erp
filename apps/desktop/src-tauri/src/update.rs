//! Actualizar un computador de la oficina con el programa del computador central (D-OFICINA-03).
//!
//! NÚCLEO en Windows es un solo ejecutable. El computador conectado le pide al central la huella de
//! su programa; si es distinta de la propia, lo trae por el mismo canal cifrado de la oficina, en
//! partes, comprueba el tamaño y la huella, y cambia su ejecutable por el nuevo. El anterior queda
//! al lado como copia (`….anterior`). Nada sale de la red local.
//!
//! Aquí está lo que no depende de la red ni de la ventana: describir un programa, leerlo por partes
//! y hacer el cambio. Así se prueba con archivos comunes.

use data_encoding::HEXLOWER;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

/// Tamaño de cada parte que viaja del central al otro computador.
pub const CHUNK: usize = 2 * 1024 * 1024;
/// Un programa más grande que esto no es NÚCLEO: no se trae.
const MAX_SIZE: u64 = 400 * 1024 * 1024;

/// El programa instalado en un computador, lo justo para compararlo y comprobarlo.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramInfo {
    pub version: String,
    /// Huella SHA-256 del ejecutable (hexadecimal).
    pub sha256: String,
    pub size: u64,
    /// Sistema y procesador: solo se copia entre computadores iguales.
    pub os: String,
    pub arch: String,
}

impl ProgramInfo {
    pub fn same_platform(&self, other: &Self) -> bool {
        self.os == other.os && self.arch == other.arch
    }
}

fn sha256_of(path: &Path) -> std::io::Result<(String, u64)> {
    let mut f = File::open(path)?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1024 * 1024];
    let mut size = 0u64;
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
        size += n as u64;
    }
    Ok((HEXLOWER.encode(&h.finalize()), size))
}

/// Describe el programa que está en `path`.
pub fn info_of(path: &Path) -> std::io::Result<ProgramInfo> {
    let (sha256, size) = sha256_of(path)?;
    Ok(ProgramInfo {
        version: env!("CARGO_PKG_VERSION").into(),
        sha256,
        size,
        os: std::env::consts::OS.into(),
        arch: std::env::consts::ARCH.into(),
    })
}

type Cached = (PathBuf, u64, Option<SystemTime>, ProgramInfo);

/// En las pruebas, el «programa de este computador» puede ser un archivo chico en vez del
/// ejecutable de pruebas (cientos de megabytes).
#[cfg(test)]
pub static TEST_PROGRAM: Mutex<Option<PathBuf>> = Mutex::new(None);

/// El programa de este computador. La huella se calcula una vez y se recuerda mientras el archivo
/// no cambie (tamaño y fecha).
pub fn own() -> Result<(PathBuf, ProgramInfo), String> {
    static CACHE: Mutex<Option<Cached>> = Mutex::new(None);
    #[cfg(test)]
    let path = match TEST_PROGRAM.lock().ok().and_then(|p| p.clone()) {
        Some(p) => p,
        None => std::env::current_exe().map_err(|e| e.to_string())?,
    };
    #[cfg(not(test))]
    let path = std::env::current_exe().map_err(|e| e.to_string())?;
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    let stamp = (meta.len(), meta.modified().ok());
    if let Ok(c) = CACHE.lock()
        && let Some((p, len, at, info)) = c.as_ref()
        && *p == path
        && (*len, *at) == stamp
    {
        return Ok((path, info.clone()));
    }
    let info = info_of(&path).map_err(|e| e.to_string())?;
    if let Ok(mut c) = CACHE.lock() {
        *c = Some((path.clone(), stamp.0, stamp.1, info.clone()));
    }
    Ok((path, info))
}

/// Una parte del programa, desde `offset`. Vacía cuando ya no queda nada.
pub fn chunk_of(path: &Path, offset: u64) -> std::io::Result<Vec<u8>> {
    let mut f = File::open(path)?;
    f.seek(SeekFrom::Start(offset))?;
    let mut buf = vec![0u8; CHUNK];
    let mut n = 0;
    while n < CHUNK {
        let r = f.read(&mut buf[n..])?;
        if r == 0 {
            break;
        }
        n += r;
    }
    buf.truncate(n);
    Ok(buf)
}

/// Dónde se deja el programa mientras se trae y dónde queda la copia del anterior.
pub fn staging(current: &Path) -> (PathBuf, PathBuf) {
    let with = |suffix: &str| {
        let mut name = current.file_name().unwrap_or_default().to_os_string();
        name.push(suffix);
        current.with_file_name(name)
    };
    (with(".nuevo"), with(".anterior"))
}

/// ¿Lo que se trajo es exactamente el programa que anunció el central?
pub fn verify(fresh: &Path, expected: &ProgramInfo) -> Result<(), String> {
    if expected.size == 0 || expected.size > MAX_SIZE {
        return Err("el computador central anunció un programa de tamaño inválido".into());
    }
    let (sha256, size) = sha256_of(fresh).map_err(|e| e.to_string())?;
    if size != expected.size || sha256 != expected.sha256 {
        return Err(
            "lo que llegó no coincide con el programa del computador central (se cortó la conexión o cambió mientras se traía): inténtalo de nuevo"
                .into(),
        );
    }
    if expected.os == "windows" {
        let mut head = [0u8; 2];
        let ok = File::open(fresh)
            .and_then(|mut f| f.read_exact(&mut head))
            .is_ok();
        if !ok || &head != b"MZ" {
            return Err("lo que envió el computador central no es un programa de Windows".into());
        }
    }
    Ok(())
}

/// Copias que quedaron en uso en una actualización anterior: `….anterior-1`, `….anterior-2`…
const ASIDE_MAX: u32 = 50;
fn aside(backup: &Path, n: u32) -> PathBuf {
    let mut name = backup.file_name().unwrap_or_default().to_os_string();
    name.push(format!("-{n}"));
    backup.with_file_name(name)
}

/// Borra las copias que quedaron apartadas y que ya nadie usa. Se llama al abrir NÚCLEO y antes de
/// cada actualización; lo que siga en uso queda para la próxima.
pub fn clean_aside(current: &Path) {
    let (_, backup) = staging(current);
    for n in 1..=ASIDE_MAX {
        let _ = std::fs::remove_file(aside(&backup, n));
    }
}

/// Deja libre el nombre de la copia anterior. Si un proceso la está usando (el puente de Claude,
/// `nucleo-erp --mcp`, sigue vivo desde la actualización pasada), Windows no deja borrarla pero sí
/// renombrarla: se aparta con otro nombre y se borra cuando quede libre.
fn free_backup(current: &Path, backup: &Path) -> std::io::Result<()> {
    clean_aside(current);
    if std::fs::symlink_metadata(backup).is_err() {
        return Ok(());
    }
    let Err(denied) = std::fs::remove_file(backup) else {
        return Ok(());
    };
    for n in 1..=ASIDE_MAX {
        let to = aside(backup, n);
        if std::fs::symlink_metadata(&to).is_err() && std::fs::rename(backup, &to).is_ok() {
            return Ok(());
        }
    }
    Err(denied)
}

/// Cambia el programa: el actual pasa a ser la copia «anterior» y el nuevo toma su lugar. Windows
/// deja renombrar un programa en uso (no borrarlo), por eso el cambio se hace con dos renombres. Si
/// el segundo falla, se devuelve el actual a su sitio.
pub fn swap(current: &Path, fresh: &Path) -> Result<PathBuf, String> {
    let (_, backup) = staging(current);
    let why = |what: &str, e: std::io::Error| {
        format!(
            "no se pudo {what} ({e}). NÚCLEO no cambió. Si se repite, instala la versión nueva con el instalador"
        )
    };
    free_backup(current, &backup).map_err(|e| why("quitar la copia anterior", e))?;
    std::fs::rename(current, &backup).map_err(|e| why("apartar el programa actual", e))?;
    if let Err(e) = std::fs::rename(fresh, current) {
        let _ = std::fs::rename(&backup, current);
        return Err(why("poner el programa nuevo", e));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(current, std::fs::Permissions::from_mode(0o755));
    }
    Ok(backup)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(dir: &Path, name: &str, bytes: &[u8]) -> PathBuf {
        let p = dir.join(name);
        std::fs::write(&p, bytes).unwrap();
        p
    }

    #[test]
    fn el_programa_viaja_por_partes_y_se_comprueba_antes_de_cambiarlo() {
        let dir = tempfile::tempdir().unwrap();
        // «Central»: un programa de algo más de dos partes.
        let mut bytes = b"MZ".to_vec();
        bytes.extend((0..(CHUNK * 2 + 4321)).map(|i| (i % 251) as u8));
        let central = file(dir.path(), "central.exe", &bytes);
        let mut info = info_of(&central).unwrap();
        info.os = "windows".into();
        assert_eq!(info.size, bytes.len() as u64);

        // «Otro computador»: tiene otra versión y trae la del central por partes.
        let current = file(dir.path(), "nucleo-erp.exe", b"MZ version vieja");
        let (fresh, backup) = staging(&current);
        assert_eq!(fresh.file_name().unwrap(), "nucleo-erp.exe.nuevo");
        let mut got = Vec::new();
        loop {
            let part = chunk_of(&central, got.len() as u64).unwrap();
            if part.is_empty() {
                break;
            }
            assert!(part.len() <= CHUNK);
            got.extend(part);
        }
        std::fs::write(&fresh, &got).unwrap();
        verify(&fresh, &info).unwrap();

        assert_eq!(swap(&current, &fresh).unwrap(), backup);
        assert_eq!(
            std::fs::read(&current).unwrap(),
            bytes,
            "quedó el del central"
        );
        assert_eq!(std::fs::read(&backup).unwrap(), b"MZ version vieja");
        assert!(!fresh.exists());

        // Una segunda actualización reemplaza la copia anterior.
        std::fs::write(&fresh, b"MZ otra").unwrap();
        swap(&current, &fresh).unwrap();
        assert_eq!(std::fs::read(&backup).unwrap(), bytes);
        assert_eq!(std::fs::read(&current).unwrap(), b"MZ otra");
    }

    /// El caso del computador de Sofía (28-12): el puente de Claude seguía abierto desde la copia
    /// anterior y Windows no dejaba borrarla. Aquí la copia que «no se puede borrar» es una carpeta:
    /// `remove_file` falla y renombrarla sí funciona, igual que con un programa en uso.
    #[test]
    fn la_copia_anterior_en_uso_no_impide_actualizar() {
        let dir = tempfile::tempdir().unwrap();
        let current = file(dir.path(), "nucleo-erp.exe", b"MZ actual");
        let (fresh, backup) = staging(&current);
        std::fs::create_dir(&backup).unwrap();
        std::fs::write(&fresh, b"MZ nueva").unwrap();
        swap(&current, &fresh).unwrap();
        assert_eq!(std::fs::read(&current).unwrap(), b"MZ nueva");
        assert_eq!(std::fs::read(&backup).unwrap(), b"MZ actual");
        assert!(
            aside(&backup, 1).is_dir(),
            "la que estaba en uso quedó aparte"
        );

        // Otra actualización con la primera todavía en uso: no choca con ella.
        std::fs::remove_file(&backup).unwrap();
        std::fs::create_dir(&backup).unwrap();
        std::fs::write(&fresh, b"MZ otra").unwrap();
        swap(&current, &fresh).unwrap();
        assert_eq!(std::fs::read(&current).unwrap(), b"MZ otra");
        assert!(aside(&backup, 2).is_dir());

        // Cuando quedan libres, se borran solas.
        let old = file(dir.path(), "nucleo-erp.exe.anterior-3", b"MZ libre");
        clean_aside(&current);
        assert!(!old.exists());
        assert!(backup.exists(), "la copia del anterior se conserva");
    }

    #[test]
    fn lo_que_no_coincide_no_se_instala() {
        let dir = tempfile::tempdir().unwrap();
        let central = file(dir.path(), "central.exe", b"MZ programa del central");
        let mut info = info_of(&central).unwrap();
        info.os = "windows".into();
        // Llegó cortado.
        let cut = file(dir.path(), "cortado", b"MZ programa del");
        assert!(verify(&cut, &info).unwrap_err().contains("no coincide"));
        // Mismo tamaño, otro contenido.
        let other = file(dir.path(), "otro", b"MZ programa del centrbl");
        assert!(verify(&other, &info).is_err());
        // No es un programa de Windows aunque la huella calce.
        let text = file(dir.path(), "texto", b"hola");
        let mut fake = info_of(&text).unwrap();
        fake.os = "windows".into();
        assert!(verify(&text, &fake).unwrap_err().contains("Windows"));
        // Tamaños absurdos.
        let mut huge = info.clone();
        huge.size = MAX_SIZE + 1;
        assert!(verify(&central, &huge).is_err());
        // Si el nuevo no está, el actual vuelve a su sitio.
        let current = file(dir.path(), "nucleo-erp.exe", b"MZ actual");
        let err = swap(&current, &dir.path().join("no-existe")).unwrap_err();
        assert!(err.contains("NÚCLEO no cambió"));
        assert_eq!(std::fs::read(&current).unwrap(), b"MZ actual");
        // Otra plataforma no se copia.
        let mut mac = info.clone();
        mac.os = "macos".into();
        assert!(!info.same_platform(&mac));
    }
}
