//! Carpetas de documentos: la persona las autoriza por nombre, el asistente lista, lee y adjunta
//! solo dentro de ellas, y NÚCLEO (no el modelo) controla tipo, tamaño y que nada salga de ahí.

use nucleo_app::browser_ops::BrowserSettings;
use nucleo_app::doc_ops::{DocFolder, DocPick, DocRoots, MAX_DOC_BYTES};
use nucleo_app::mail_ops::{MailDraft, MailSetup};
use nucleo_app::wsp_ops::WspDraft;
use nucleo_app::{AppService, BusinessProfile, CompanySession, MemoryKeyStore};
use std::path::Path;

struct World {
    _data: tempfile::TempDir,
    _app: AppService,
    s: CompanySession,
    docs: tempfile::TempDir,
    downloads: tempfile::TempDir,
}

fn world() -> World {
    let data = tempfile::tempdir().unwrap();
    let mut app = AppService::open(data.path(), Box::new(MemoryKeyStore::default())).unwrap();
    let c = app
        .create_company("Data Logger", BusinessProfile::Empresa)
        .unwrap();
    let mut s = app.open_company(&c.company.uid).unwrap();
    let docs = tempfile::tempdir().unwrap();
    let downloads = tempfile::tempdir().unwrap();
    s.set_doc_roots(DocRoots {
        downloads: downloads.path().to_path_buf(),
        sii_default: downloads.path().join("sii"),
    });
    World {
        _data: data,
        _app: app,
        s,
        docs,
        downloads,
    }
}

fn put(dir: &Path, rel: &str, bytes: &[u8]) {
    let p = dir.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, bytes).unwrap();
}

fn folder(name: &str, path: &Path) -> DocFolder {
    DocFolder {
        name: name.into(),
        path: path.to_string_lossy().into_owned(),
    }
}

fn pick(folder: &str, file: &str) -> DocPick {
    DocPick {
        folder: folder.into(),
        file: file.into(),
    }
}

#[test]
fn las_carpetas_las_autoriza_solo_la_persona() {
    let mut w = world();
    // De fábrica: solo las carpetas de NÚCLEO.
    let v = w.s.doc_folders().unwrap();
    assert_eq!(
        v.folders
            .iter()
            .map(|f| f.name.as_str())
            .collect::<Vec<_>>(),
        vec!["descargas", "envios", "sii", "cotizaciones"]
    );
    assert!(v.folders.iter().all(|f| f.builtin));
    assert!(v.extensions.contains(&"pdf".to_string()));
    assert_eq!(v.max_bytes, MAX_DOC_BYTES);

    // El asistente no amplía lo que puede ver.
    w.s.set_via_agent(true);
    let e =
        w.s.doc_folders_save(&[folder("fichas", w.docs.path())])
            .unwrap_err()
            .to_string();
    assert!(e.contains("la persona"), "{e}");
    w.s.set_via_agent(false);

    // Nombres que no sirven, rutas que no existen, un disco completo y los datos de NÚCLEO.
    for (name, path) in [
        ("sii", w.docs.path().to_path_buf()),
        ("mis fichas", w.docs.path().to_path_buf()),
        ("fichas", w.docs.path().join("no-existe")),
        ("disco", Path::new("/").to_path_buf()),
    ] {
        assert!(
            w.s.doc_folders_save(&[folder(name, &path)]).is_err(),
            "{name} {}",
            path.display()
        );
    }
    let data_dir = w._data.path().to_path_buf();
    let e =
        w.s.doc_folders_save(&[folder("datos", &data_dir)])
            .unwrap_err()
            .to_string();
    assert!(e.contains("datos internos"), "{e}");
    let e =
        w.s.doc_folders_save(&[
            folder("fichas", w.docs.path()),
            folder("fichas", w.docs.path()),
        ])
        .unwrap_err()
        .to_string();
    assert!(e.contains("dos veces"), "{e}");

    let v =
        w.s.doc_folders_save(&[folder(" Fichas ", w.docs.path())])
            .unwrap();
    let mine = v.folders.last().unwrap();
    assert_eq!(mine.name, "fichas");
    assert!(mine.exists && !mine.builtin);
    // Guardar una lista vacía las quita.
    assert_eq!(w.s.doc_folders_save(&[]).unwrap().folders.len(), 4);
}

#[test]
fn lista_y_busca_solo_documentos_dentro_de_la_carpeta() {
    let mut w = world();
    put(w.docs.path(), "Ficha RC-5.pdf", b"%PDF-1.4 rc5");
    put(w.docs.path(), "Ficha RC-4H.pdf", b"%PDF-1.4 rc4h");
    put(w.docs.path(), "notas.txt", b"hola");
    put(w.docs.path(), "certificado.pfx", b"secreto");
    put(w.docs.path(), ".oculto.pdf", b"%PDF-1.4");
    put(
        w.docs.path(),
        "Protocolos/Verificación cámara.pdf",
        b"%PDF-1.4 v",
    );
    put(w.docs.path(), "Protocolos/2026/Mapeo térmico.docx", b"PK..");
    w.s.doc_folders_save(&[folder("fichas", w.docs.path())])
        .unwrap();

    // Un nivel: la subcarpeta primero, después los documentos; ni el certificado ni lo oculto.
    let l = w.s.doc_list("fichas", "", "").unwrap();
    let names: Vec<&str> = l.entries.iter().map(|e| e.name.as_str()).collect();
    assert_eq!(names[0], "Protocolos");
    assert!(l.entries[0].dir);
    assert_eq!(names.len(), 4, "{names:?}");
    assert!(names.contains(&"Ficha RC-5.pdf") && names.contains(&"notas.txt"));
    assert!(
        !names
            .iter()
            .any(|n| n.contains("pfx") || n.contains("oculto"))
    );
    assert!(!l.more);
    assert_eq!(l.entries[1].modified.len(), 10);

    // Subcarpeta, y búsqueda sin tildes que baja por las subcarpetas.
    let l = w.s.doc_list("fichas", "Protocolos", "").unwrap();
    assert_eq!(l.sub, "Protocolos");
    assert_eq!(l.entries.len(), 2);
    let l = w.s.doc_list("fichas", "", "mapeo termico").unwrap();
    assert_eq!(l.entries.len(), 1);
    assert_eq!(l.entries[0].name, "Protocolos/2026/Mapeo térmico.docx");
    let l = w.s.doc_list("FICHAS", "", "ficha rc").unwrap();
    assert_eq!(l.entries.len(), 2);

    // Lo que no existe se dice; no se sale con «..».
    assert!(
        w.s.doc_list("otra", "", "")
            .unwrap_err()
            .to_string()
            .contains("fichas")
    );
    assert!(w.s.doc_list("fichas", "../", "").is_err());
    assert!(w.s.doc_list("fichas", "NoHay", "").is_err());

    // Las carpetas de NÚCLEO también se listan: descargas usa la del computador.
    put(w.downloads.path(), "cartola.csv", b"a;b");
    let l = w.s.doc_list("descargas", "", "").unwrap();
    assert_eq!(l.entries[0].name, "cartola.csv");
    // Si la persona eligió otra carpeta de descargas, vale esa.
    let other = tempfile::tempdir().unwrap();
    put(other.path(), "blue.123.pdf", b"%PDF-1.4");
    w.s.browser_save_settings(&BrowserSettings {
        download_dir: other.path().to_string_lossy().into_owned(),
        ..Default::default()
    })
    .unwrap();
    assert_eq!(
        w.s.doc_list("envios", "", "").unwrap().entries[0].name,
        "blue.123.pdf"
    );
}

#[test]
fn un_archivo_se_resuelve_con_todas_las_reglas() {
    let mut w = world();
    put(w.docs.path(), "Ficha RC-5.pdf", b"%PDF-1.4 rc5");
    put(w.docs.path(), "Protocolos/Verificación.pdf", b"%PDF-1.4 v");
    put(w.docs.path(), "certificado.pfx", b"secreto");
    put(w.docs.path(), "vacio.pdf", b"");
    let outside = tempfile::tempdir().unwrap();
    put(outside.path(), "ajeno.pdf", b"%PDF-1.4 ajeno");
    w.s.doc_folders_save(&[folder("fichas", w.docs.path())])
        .unwrap();

    let f = w.s.doc_find(&pick("fichas", "Ficha RC-5.pdf")).unwrap();
    assert_eq!(
        (f.name.as_str(), f.ext.as_str(), f.bytes),
        ("Ficha RC-5.pdf", "pdf", 12)
    );
    let (f, data) =
        w.s.doc_read(&pick("fichas", "Protocolos\\Verificación.pdf"))
            .unwrap();
    assert_eq!(f.rel, "Protocolos/Verificación.pdf");
    assert_eq!(f.name, "Verificación.pdf");
    assert!(data.starts_with(b"%PDF-"));

    // Los nombres de las herramientas («carpeta», «archivo») se leen igual.
    let p: DocPick = serde_json::from_value(
        serde_json::json!({ "carpeta": "fichas", "archivo": "Ficha RC-5.pdf" }),
    )
    .unwrap();
    assert_eq!(p, pick("fichas", "Ficha RC-5.pdf"));

    for (file, why) in [
        ("../ajeno.pdf", "válido"),
        ("certificado.pfx", "documento"),
        ("vacio.pdf", "hasta"),
        ("no-esta.pdf", "no encuentro"),
        ("", "nombre"),
    ] {
        let e = w.s.doc_find(&pick("fichas", file)).unwrap_err().to_string();
        assert!(e.contains(why), "{file}: {e}");
    }
    let abs = outside.path().join("ajeno.pdf");
    assert!(
        w.s.doc_find(&pick("fichas", &abs.to_string_lossy()))
            .is_err()
    );

    // Un enlace dentro de la carpeta que apunta afuera no se sigue ni se lista.
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(
            outside.path().join("ajeno.pdf"),
            w.docs.path().join("enlace.pdf"),
        )
        .unwrap();
        std::os::unix::fs::symlink(outside.path(), w.docs.path().join("afuera")).unwrap();
        let e =
            w.s.doc_find(&pick("fichas", "enlace.pdf"))
                .unwrap_err()
                .to_string();
        assert!(e.contains("fuera de la carpeta"), "{e}");
        assert!(w.s.doc_find(&pick("fichas", "afuera/ajeno.pdf")).is_err());
        let names: Vec<String> =
            w.s.doc_list("fichas", "", "ajeno")
                .unwrap()
                .entries
                .into_iter()
                .map(|e| e.name)
                .collect();
        assert!(names.is_empty(), "{names:?}");
    }
}

fn mail() -> MailSetup {
    MailSetup {
        host: "smtp.titan.email".into(),
        port: None,
        security: "tls".into(),
        username: "ventas@datalogger.cl".into(),
        password: "clave-de-prueba".into(),
        from_name: "Data Logger".into(),
        from_email: "ventas@datalogger.cl".into(),
        ..Default::default()
    }
}

#[test]
fn un_correo_adjunta_archivos_por_carpeta_y_nombre() {
    let mut w = world();
    put(w.docs.path(), "Ficha RC-5.pdf", b"%PDF-1.4 rc5");
    put(w.docs.path(), "Lista de precios.xlsx", b"PK planilla");
    put(w.docs.path(), "certificado.pfx", b"secreto");
    w.s.doc_folders_save(&[folder("fichas", w.docs.path())])
        .unwrap();
    w.s.mail_save(&mail()).unwrap();

    let draft = |files: Vec<DocPick>| MailDraft {
        kind: "otro".into(),
        to: "cliente@empresa.cl".into(),
        subject: "Ficha técnica RC-5".into(),
        body: "Adjunto la ficha.".into(),
        files,
        ..Default::default()
    };
    let m =
        w.s.mail_plan(&draft(vec![
            pick("fichas", "Ficha RC-5.pdf"),
            pick("fichas", "Lista de precios.xlsx"),
        ]))
        .unwrap();
    assert_eq!(
        m.attachments
            .iter()
            .map(|a| a.name.as_str())
            .collect::<Vec<_>>(),
        vec!["Ficha RC-5.pdf", "Lista de precios.xlsx"]
    );
    assert_eq!(m.attachments[0].data, b"%PDF-1.4 rc5");
    // El registro del correo dice qué se adjuntó.
    assert_eq!(
        m.draft.reference.as_deref(),
        Some("Ficha RC-5.pdf, Lista de precios.xlsx")
    );

    // Lo que no es un documento, lo que no está y el mismo nombre dos veces no salen.
    assert!(
        w.s.mail_plan(&draft(vec![pick("fichas", "certificado.pfx")]))
            .is_err()
    );
    assert!(
        w.s.mail_plan(&draft(vec![pick("fichas", "../x.pdf")]))
            .is_err()
    );
    assert!(
        w.s.mail_plan(&draft(vec![pick("otra", "Ficha RC-5.pdf")]))
            .is_err()
    );
    let e =
        w.s.mail_plan(&draft(vec![
            pick("fichas", "Ficha RC-5.pdf"),
            pick("fichas", "Ficha RC-5.pdf"),
        ]))
        .unwrap_err()
        .to_string();
    assert!(e.contains("dos adjuntos"), "{e}");
    let many: Vec<DocPick> = (0..6).map(|_| pick("fichas", "Ficha RC-5.pdf")).collect();
    assert!(
        w.s.mail_plan(&draft(many))
            .unwrap_err()
            .to_string()
            .contains("hasta 5")
    );
}

#[test]
fn whatsapp_adjunta_documentos_ademas_de_cotizaciones() {
    let mut w = world();
    put(w.docs.path(), "Fichas/Ficha RC-5.pdf", b"%PDF-1.4 rc5");
    put(w.docs.path(), "foto equipo.jpg", b"\xff\xd8\xff jpg");
    w.s.doc_folders_save(&[folder("fichas", w.docs.path())])
        .unwrap();

    let p =
        w.s.wsp_plan(&WspDraft {
            telefono: "+56 9 1234 5678".into(),
            texto: "Te envío la ficha.".into(),
            files: vec![
                pick("fichas", "Fichas/Ficha RC-5.pdf"),
                pick("fichas", "foto equipo.jpg"),
            ],
            ..Default::default()
        })
        .unwrap();
    assert_eq!(p.archivos, vec!["Ficha RC-5.pdf", "foto equipo.jpg"]);
    assert_eq!(p.adjuntos[0], pick("fichas", "Fichas/Ficha RC-5.pdf"));
    assert_eq!(p.referencia, "Ficha RC-5.pdf, foto equipo.jpg");

    // Solo archivos, sin texto, también es un mensaje; más de tres no.
    assert!(
        w.s.wsp_plan(&WspDraft {
            telefono: "+56 9 1234 5678".into(),
            files: vec![pick("fichas", "foto equipo.jpg")],
            ..Default::default()
        })
        .is_ok()
    );
    let four: Vec<DocPick> = (0..4).map(|_| pick("fichas", "foto equipo.jpg")).collect();
    assert!(
        w.s.wsp_plan(&WspDraft {
            telefono: "+56 9 1234 5678".into(),
            texto: "x".into(),
            files: four,
            ..Default::default()
        })
        .is_err()
    );
    assert!(
        w.s.wsp_plan(&WspDraft {
            telefono: "+56 9 1234 5678".into(),
            texto: "x".into(),
            files: vec![pick("fichas", "../afuera.pdf")],
            ..Default::default()
        })
        .is_err()
    );
}
