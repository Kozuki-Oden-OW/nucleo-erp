// @ts-nocheck — Casos de la extensión «Correo Titan»: avisos con el formato real de cada banco y datos inventados.
// Avisos de banco con el formato real de cada banco, pero con nombres, RUT y cuentas inventados.
import { expect, test } from "vitest";
import { leerAviso, bancoDe, leerMonto, rutValido } from "./mailBank";
import { htmlATexto, textoLimpio, sinCita, normalizar, asuntoBase } from "./mailText";

const dv = (c) => { let s = 0, m = 2; for (const x of String(c).split("").reverse()) { s += +x * m; m = m === 7 ? 2 : m + 1; } const r = 11 - (s % 11); return r === 11 ? "0" : r === 10 ? "K" : String(r); };
const R1 = `76.123.456-${dv(76123456)}`, R2 = `12345678-${dv(12345678)}`, R3 = `76.555.444-${dv(76555444)}`;
const PROPIOS = ["77.334.963-0"];
const casos = [];
const caso = (nombre, entrada, esperado) => casos.push({ nombre, entrada, esperado });

// BancoEstado: el texto plano trae etiquetas HTML mezcladas; se usa el HTML.
const htmlBE = `<html><head><style>td{color:red}</style></head><body><table><tr><td>Estimado(a) Sr(a). Data Logger Chile Spa</td></tr>
<tr><td colspan='2'>Hemos realizado una Transferencia instruida por nuestro cliente <strong>ACME FRIO SpA</strong></td></tr>
<tr><th colspan='2'><strong>Datos de la Operaci&oacute;n</strong></th></tr>
<tr><td>Nombre Empresa</td><td>Data Logger Chile Spa</td></tr><tr><td>Rut Empresa</td><td>77.334.963-0</td></tr>
<tr><td>Fecha de Pago</td><td>09/12/2026 - 11:41</td></tr><tr><td>Banco</td><td>BANCO DE CREDITO E INVERSIONES</td></tr>
<tr><td>Tipo Cuenta</td><td>CCT</td></tr><tr><td>Nro. Cuenta</td><td>000000000011223344</td></tr>
<tr><td><strong>Monto</strong></td><td><strong>$5.000.000</strong></td></tr>
<tr><th colspan='2'><strong>Descripci&oacute;n</strong></th></tr><tr><td colspan='2'>pago 1 de 2 cotizacion 1571 - 140 RC-4H PRO</td></tr></table>
<p>Para consultas, comuníquese con Soporte Internet</p></body></html>`;
const planoBE = "Email\nBancoEstado\n\nEstimado(a) Sr(a). Data Logger Chile Spa\n <tr><td colspan='2' style='padding-top: 40px;'><img src='x.png'/></td></tr><tr><td>Hemos realizado una Transferencia instruida por nuestro cliente <strong>ACME FRIO SpA</strong></td></tr>";
caso("BancoEstado", { de: "notificaciones@correo.bancoestado.cl", asunto: "Aviso de Transferencia de Fondos BancoEstado", texto: textoLimpio({ text: planoBE, html: htmlBE }) },
  { banco: "BancoEstado", pagador: "ACME FRIO SpA", rut_pagador: "", monto: 5000000, fecha: "2026-12-09", hora: "11:41", n_operacion: "", mensaje: "pago 1 de 2 cotizacion 1571 - 140 RC-4H PRO", cuenta_destino: "11223344" });

caso("Banco de Chile empresas", { de: "serviciodetransferencias@bancochile.cl", asunto: "PAGO OC 512527",
  texto: "Logo Banco de Chile\nCOMPROBANTE DE TRANSFERENCIA\nTe informamos que SERVICIOS DEL NORTE SPA ha instruido la siguiente transferencia:\nDatos de Destino\nNombre Beneficiario\nData Logger Chile Spa\nCuenta de abono\n11223344\nDatos de Origen\nCuenta de cargo\n3190000001\nMonto Operación\n$223.196\nFecha y hora:\n01/12/2026 17:41\nID de la operación:\nINT_EMP2612011741126957767010\nSi tienes dudas o consultas, puedes llamar a Fonobank Empresas" },
  { banco: "Banco de Chile", pagador: "SERVICIOS DEL NORTE SPA", rut_pagador: "", monto: 223196, fecha: "2026-12-01", hora: "17:41", n_operacion: "INT_EMP2612011741126957767010", mensaje: "PAGO OC 512527", cuenta_destino: "11223344" });

caso("Banco de Chile personas", { de: "serviciodetransferencias@bancochile.cl", asunto: "Aviso de transferencia de fondos",
  texto: "Comprobante de transferencia electrónica de fondos\nEstimado(a): datalogger chile spa\nTe informamos que nuestro(a) cliente Maria Jose Perez ha efectuado una transferencia de fondos a tu cuenta con el siguiente detalle:\nDatos de cuenta\nFecha\n27/11/2026\nAsunto\nDatos de destinatario\nNombre y Apellido\ndatalogger chile spa\nRut\n77334963-0\nEmail\nventas@elitechchile.cl\nBanco\nBanco BCI/MACHBANK\nCuenta destino\nCuenta Corriente\n00-001-12233-44\nMonto\n$350.000\nNúmero de comprobante\nTEFMBCO2611271234126854338740\nFecha y Hora:\nviernes 27 de noviembre de 2026 12:36" },
  { banco: "Banco de Chile", pagador: "Maria Jose Perez", rut_pagador: "", monto: 350000, fecha: "2026-11-27", hora: "12:36", n_operacion: "TEFMBCO2611271234126854338740", mensaje: "", cuenta_destino: "11223344" });

caso("Santander", { de: "mensajeria@santander.cl", asunto: "Aviso de Transferencia de Fondos Nro. 20261130050423720118",
  texto: "Aviso de transferencia de fondos - Destinatario\n\nEstimados Señores: Data Logger Chile Spa\nLe informamos, que por instrucción de nuestro cliente LABORATORIO EJEMPLO SPA hoy 30/11/2026 12:21 hemos realizado una transferencia de fondos hacia su cuenta Nro. 00000000000011223344 del BANCO DE CREDITO E INVERSIONES por el monto 698.604 , moneda PESOS DE CHILE.\nAdjuntamos información provista por nuestro cliente:ODC237 DATA LOGGER CHILE SPA\nAtentamente, Banco Santander Chile" },
  { banco: "Santander", pagador: "LABORATORIO EJEMPLO SPA", rut_pagador: "", monto: 698604, fecha: "2026-11-30", hora: "12:21", n_operacion: "20261130050423720118", mensaje: "ODC237 DATA LOGGER CHILE SPA", cuenta_destino: "11223344" });

const planoScotia = "Scotiabank - Banca Persona \n \n \n \n Aviso importante\n \n Transferencia de fondos recibida\n \n &iexcl;Hola Data logger Chile!\n \n \n Con fecha de hoy 27/11/2026, nuestro cliente el Sr(a) JUAN ANDRES SOTO ROJAS ha instruido transferencia de fondos a tu cuenta N&deg; 11223344.\n \n \n Nombre Destinatario\n \n :\n \n Data logger Chile\n \n N&uacute;mero de Cuenta\n \n :\n \n 11223344\n \n Banco \n \n :\n \n BANCO BCI/MACHBANK\n \n Monto\n \n :\n \n $257.588\n \n Mensaje\n \n :\n \n 3 Narbach\n \n Cordialmente. \n Scotiabank Chile";
caso("Scotiabank", { de: "avisos.info@scotiabank.cl", asunto: "Aviso de Transferencia", texto: textoLimpio({ text: planoScotia }), fecha: new Date("2026-11-27T15:51:00Z") },
  { banco: "Scotiabank", pagador: "JUAN ANDRES SOTO ROJAS", rut_pagador: "", monto: 257588, fecha: "2026-11-27", hora: "", n_operacion: "", mensaje: "3 Narbach", cuenta_destino: "11223344" });

caso("Banco Security", { de: "noresponder@bancosecurity.cl", asunto: "Aviso de transferencia desde Banco Security",
  texto: "Estimado(a) Data Logger Chile Spa\n\nNuestro(a) cliente MARIA JOSE PEREZ LEIVA le ha transferido fondos a su cuenta.\n\nDatos de Transferencia\n\nMonto:\n\n$ 350.000\n\nMotivo:\n\nPAGO 1 DE 2 COT 1535 MAS  4 UNIDADES\n\nCuenta de destino:\n\n11223344\n\nBanco:\n\nBCI\n\nFecha y hora:\n\n26/11/2026 14:43 hrs.\n\nNº de operación:\n\n01078912192\n\n¿Aún no eres cliente?" },
  { banco: "Banco Security", pagador: "MARIA JOSE PEREZ LEIVA", rut_pagador: "", monto: 350000, fecha: "2026-11-26", hora: "14:43", n_operacion: "01078912192", mensaje: "PAGO 1 DE 2 COT 1535 MAS 4 UNIDADES", cuenta_destino: "11223344" });

caso("BCI empresas", { de: "contacto@bci.cl", asunto: "Aviso de transferencia de fondos",
  texto: `Estimado(a)\nDe acuerdo a lo instruido por nuestro cliente COMERCIAL EJEMPLO CHILE S A, rut\n${R2}, le informamos que con fecha 19/11/2026 se ha realizado una\ntransferencia de fondos hacia la cuenta 000000000011223344 del banco\nBCI-TBANC-NOVA.\nEl detalle de esta operación es el siguiente:\nMonto transferido: $ 55,850\nTitular de la cuenta de origen:\nCOMERCIAL EJEMPLO CHILE S A\nBanco de origen:\nBCI/TBANC/NOVA\n\nNombre destinatario:\nDATA LOGGER CHILE SPA\nCuenta destinatario:\n000000000011223344\nNúmero de la operación:\n55912668\nFecha de pago:\n19/11/2026\nComentario para el destinatario:\nOC6629\nMesa Central: +562 269 75000.` },
  { banco: "BCI", pagador: "COMERCIAL EJEMPLO CHILE S A", rut_pagador: `12.345.678-${dv(12345678)}`, monto: 55850, fecha: "2026-11-19", hora: "", n_operacion: "55912668", mensaje: "OC6629", cuenta_destino: "11223344" });

caso("BCI personas", { de: "contacto@bci.cl", asunto: "Aviso de transferencia de fondos",
  texto: `Hola\nData Logger Chile Spa Has recibido una transferencia de fondos de ROJAS\nVALDIVIA PEDRO GABRIEL hacia tu cuenta del BCI-TBANC-NOVA.\n\nDetalle de la transferencia\n\nOrigen\n\nRazón social: ROJAS VALDIVIA PEDRO GABRIEL RUT: ${R2} Cuenta:\nBCI/TBANC/NOVA\n\nDestino\n\nNombre: Data Logger Chile Spa Monto transferido: $ 167,999 Nº de cuenta:\n000000000011223344 Banco: BCI-TBANC-NOVA Nº de comprobante: 55803649 Fecha:\n18/11/2026 Hora: 17:02 Correo electrónico de contacto: ventas@elitechchile.cl\nMensaje: oc 18112610\n\nPor tu seguridad, solo puedes transferir un monto máximo diario de $7.000.000 a\ncada destinatario.` },
  { banco: "BCI", pagador: "ROJAS VALDIVIA PEDRO GABRIEL", rut_pagador: `12.345.678-${dv(12345678)}`, monto: 167999, fecha: "2026-11-18", hora: "17:02", n_operacion: "55803649", mensaje: "oc 18112610", cuenta_destino: "11223344" });

caso("Itaú", { de: "itauempresas@itau.cl", asunto: "Comprobante de Transferencia a Terceros",
  texto: textoLimpio({ text: "Personal Bank\n[http://banco.itau.cl/x.png]\nbanco ItaÃº\n\nComprobante de transferencia a terceros\n\nHola Data Logger Chile SPA, adjuntamos el detalle de la transferencia realizada\npor CONSORCIO EJEMPLO-NORTE SPA.\n\nMonto de transferencia\n\n$ 33.850\n\nMensaje de CONSORCIO EJEMPLO-NORTE SPA:\n\nPago OC 253199\n\nDatos de Data Logger Chile SPA\n\nDestinatario: Data Logger Chile SPA\n\nRUT destinatario: 77.334.963-0\n\nNúmero de cuenta: 11223344\n\nBanco: BCI / MACHBANK\n\nEmail: ven***@eli*********.cl\n\nFecha de la transacción: 23/11/2026 - 15:27:51" }) },
  { banco: "Itaú", pagador: "CONSORCIO EJEMPLO-NORTE SPA", rut_pagador: "", monto: 33850, fecha: "2026-11-23", hora: "15:27", n_operacion: "", mensaje: "Pago OC 253199", cuenta_destino: "11223344" });

caso("BICE transferencia", { de: "Banco BICE <reply@info.bice.cl>", asunto: "Aviso de transferencia de fondos",
  texto: `Revisa los detalles de la transferencia recibida.\n\nDATA LOGGER CHILE SPA\nSOC DE INVESTIGACION Y SERVICIOS EJEMPLO ha instruido realizar una transferencia a\nsu cuenta por:\n\nMonto:\n$ 1484942\n\nTu cuenta:\nBanco BCI - MACHBANK\nCuenta Corriente N° 11223344\n\nRUT: 77.334.963-0\nDetalle: PAGO OC.4336\n\nEnviada por:\nSOC DE INVESTIGACION Y SERVICIOS EJEMPLO\n\nRUT: ${R1}\n \n23 nov. 2026 - 11:21:00 h\nOperación N° 260787929 \n\nBanco BICE.` },
  { banco: "BICE", pagador: "SOC DE INVESTIGACION Y SERVICIOS EJEMPLO", rut_pagador: R1, monto: 1484942, fecha: "2026-11-23", hora: "11:21", n_operacion: "260787929", mensaje: "PAGO OC.4336", cuenta_destino: "11223344" });

caso("BICE nómina", { de: "reply@info.bice.cl", asunto: "Aviso de Orden de Pago a su favor por Nómina en Línea",
  texto: "Aviso de Orden de Pago a su favor por Nómina en Línea\n\nInformamos a usted que por instrucción de nuestro Cliente INVERSIONES EJEMPLO\nLIMITADA , operación Referencia 4753618, hemos recibido la siguiente orden de\npago según el siguiente detalle:\n\nTipo de pago:\n\nPago Proveedores\n\nFecha de pago:\n\n25-11-2026\n\nMedio de pago:\n\nCuenta Corriente\n\nBanco o Institución:\n\nBanco BCI - MACHBANK\n\nNúmero de Cuenta o Producto:\n\n11223344\n\nMonto:\n\n197.992\n\nNúmero de Factura:\n\nF526" },
  { banco: "BICE", pagador: "INVERSIONES EJEMPLO LIMITADA", rut_pagador: "", monto: 197992, fecha: "2026-11-25", hora: "", n_operacion: "4753618", mensaje: "Factura F526", cuenta_destino: "11223344" });

caso("Banco Falabella (texto pegado)", { de: "Banco Falabella <notificaciones@cl.bancofalabella.com>", asunto: "Aviso de transferencia de fondos recibida",
  texto: "data Logger chile spa\n \n Le informamos que hoy, 05-11-2026, nuestro(a) cliente PEDRO ERIK ROJAS ha instruido una transferencia de fondos a su cuenta con el siguiente detalle:\n \nDetalleBanco de destinoBCI MACHBANK\nCuenta de destinoCuenta Corriente 11223344\nRut destinatario773349630\nAsuntoTransferencia realizada\nMonto transferencia$98.996\n\nFecha05-11-2026\nHora10:07\nNumero de operacion497773200670\n\n Consejos para evitar fraudes:" },
  { banco: "Banco Falabella", pagador: "PEDRO ERIK ROJAS", rut_pagador: "", monto: 98996, fecha: "2026-11-05", hora: "10:07", n_operacion: "497773200670", mensaje: "", cuenta_destino: "11223344" });


// ---------- Formatos vistos en los buzones reales en diciembre de 2026 (datos inventados) ----------
const PIE_BCI = "Por tu seguridad, solo puedes transferir un monto máximo diario de $7.000.000 a cada destinatario.\n\nContáctanos 600 692 8000\n\n@BancoBci\n\n- Siempre escribe la dirección del sitio web directamente en el navegador.";
const R4 = `9.876.543-${dv(9876543)}`;

// Lo que hace la empresa (salidas): no son pagos recibidos
caso("BCI · transferencia hecha por la empresa", { de: "contacto@bci.cl", asunto: "Aviso de transferencia de fondos",
  texto: `Hola\nDATA LOGGER CHILE SPA\n\nTe informamos que la transferencia se realizó con éxito.\n\nDetalle de la transferencia\n\nOrigen\n\nRazón social:\nDATA LOGGER CHILE SPA\nRUT:\n77334963-0\nCuenta:\nBCI/TBANC/NOVA\n\nDestino\n\nNombre:\nPedro Soto\nMonto transferido:\n$ 2,000,000\nNº de cuenta:\n000000000055667788\nBanco:\nBANCO SANTANDER-SANTIAGO\nNº de comprobante:\n57844766\nFecha:\n09/12/2026\nHora:\n14:14\nCorreo electrónico de contacto:\nVENTAS@DATALOGGER.CL\nMensaje:\nSin mensaje\n${PIE_BCI}` },
  { tipo: "enviada", banco: "BCI", pagador: "", rut_pagador: "", destinatario: "Pedro Soto", rut_destinatario: "", banco_destino: "BANCO SANTANDER-SANTIAGO", monto: 2000000, fecha: "2026-12-09", hora: "14:14", n_operacion: "57844766", mensaje: "", cuenta_destino: "55667788" });

caso("BCI · firma autorizada (la misma salida, segundo correo)", { de: "contacto@bci.cl", asunto: "Autorización de firmas pendientes", fecha: new Date("2026-12-09T17:14:00Z"),
  texto: `Hola\nNICOLAS ALEJANDRO\n\nFirmaste con éxito una operación, por un total de:\n\n$2.000.000\n\nTransferencia en pesos\nNombre\nPedro Soto\nMonto autorizado\n$2.000.000\nRUT del destinatario\n${R4}\nComentario\nSIN MENSAJE\nTe recomendamos no ingresar a tu Banco en línea ni realizar transferencias desde redes públicas de internet.\n\nContáctanos 600. 692. 8000` },
  { tipo: "enviada", pagador: "", rut_pagador: "", destinatario: "Pedro Soto", rut_destinatario: R4, monto: 2000000, fecha: "2026-12-09", n_operacion: "", mensaje: "" });

caso("BCI · firma autorizada con comentario", { de: "contacto@bci.cl", asunto: "Autorización de firmas pendientes", fecha: new Date("2026-11-26T12:17:00Z"),
  texto: `Hola\nNICOLAS ALEJANDRO\n\nFirmaste con éxito una operación, por un total de:\n\n$296.989\n\nTransferencia en pesos\nNombre\nProveedor Ejemplo Limitada\nMonto autorizado\n$296.989\nRUT del destinatario\n${R1}\nComentario\nDIFERENCIA 120 RC17N\nTe recomendamos no ingresar a tu Banco en línea` },
  { tipo: "enviada", destinatario: "Proveedor Ejemplo Limitada", rut_destinatario: R1, rut_pagador: "", monto: 296989, mensaje: "DIFERENCIA 120 RC17N" });

caso("BCI · firma con error (no hubo transferencia)", { de: "contacto@bci.cl", asunto: "Autorización de firmas pendientes", fecha: new Date("2026-12-03T16:49:00Z"),
  texto: `Hola\n\nFirma con error\n¡Lo sentimos! No se pudo firmar la siguiente operación\n\nTransferencia en pesos\nNombre\nValentina\nMonto autorizado\n$19.250\nRUT del destinatario\n${R2}\nComentario\nREPARTIR FLYERS\nOcurrió un problema con la cuenta de destino.: La cuenta de destino no permite recibir transferencias.` },
  { tipo: "no realizada", monto: 19250 });

caso("BCI · aviso al destinatario de una transferencia de la empresa", { de: "contacto@bci.cl", asunto: "Aviso de transferencia de fondos",
  texto: `Estimado(a)\nDe acuerdo a lo instruido por nuestro cliente DATA LOGGER CHILE SPA, rut\n77334963-0, le informamos que con fecha 19/11/2026 se ha realizado una\ntransferencia de fondos hacia la cuenta 000000000055667788 del banco\nBANCO ESTADO.\nEl detalle de esta operación es el siguiente:\nMonto transferido: $ 45,000\nTitular de la cuenta de origen:\nDATA LOGGER CHILE SPA\n\nNombre destinatario:\nMARIA PEREZ\nCuenta destinatario:\n000000000055667788\nNúmero de la operación:\n55912000\nComentario para el destinatario:\nflete` },
  { tipo: "enviada", pagador: "", rut_pagador: "", destinatario: "MARIA PEREZ", monto: 45000, n_operacion: "55912000", mensaje: "flete", cuenta_destino: "55667788" });

// Lo que recibe la empresa
caso("BCI · recibida, una etiqueta por línea y sin mensaje", { de: "contacto@bci.cl", asunto: "Aviso de transferencia de fondos",
  texto: `Hola\nData Logger Chile Spa\n\nHas recibido una transferencia de fondos de FARMACIA EJEMPLO SPA hacia tu cuenta del BCI-TBANC-NOVA.\n\nDetalle de la transferencia\n\nOrigen\n\nRazón social:\nFARMACIA EJEMPLO SPA\nRUT:\n${R1.replace(/\./g, "")}\nCuenta:\nBCI/TBANC/NOVA\n\nDestino\n\nNombre:\nData Logger Chile Spa\nMonto transferido:\n$ 418,493\nNº de cuenta:\n000000000011223344\nBanco:\nBCI-TBANC-NOVA\nNº de comprobante:\n55011833\nFecha:\n10/11/2026\nHora:\n12:50\nCorreo electrónico de contacto:\nventas@elitechchile.cl\nMensaje:\n\n${PIE_BCI}` },
  { tipo: "recibida", pagador: "FARMACIA EJEMPLO SPA", rut_pagador: R1, monto: 418493, fecha: "2026-11-10", hora: "12:50", n_operacion: "55011833", mensaje: "", cuenta_destino: "11223344" });

caso("BancoEstado · pago a proveedores", { de: "avisodepago@nominas.bancoestado.cl", asunto: "Aviso de Pago a Proveedores",
  texto: `----------------------------------------\n\nEstimado(a) Sr(a) DATA LOGGER CHILE ,\n\nDe acuerdo a lo instruido por nuestro Cliente SERV SALUD EJEMPLO HOSP SAN PEDRO G, le informamos que hemos recibido una instrucción de pago con los siguientes datos:\n\nCualquier dificultad en la recepción conforme, deberá dirigirse directamente a SERV SALUD EJEMPLO HOSP SAN PEDRO G para su aclaración.\n\nDatos de la Instrucción de Pago\nNombre\nSERV SALUD EJEMPLO HOSP SAN PEDRO G\nRut Empresa\n${R3.replace(/\./g, "")}\nFecha Instrucción de Pago\n03/12/2026\nBanco\nBANCO DE CREDITO E INVERSIONES\nTipo de Pago\nAbono en Cuenta Corriente\nNúmero Cuenta\n000000011223344\nMonto Instruido a Pago\n$ 83,300\n\nDetalle de la Instrucción de Pago : Documentos asociados\nTipo Documento\nNúmero Documento\nFecha Vencimiento\nMonto\nObservaciones\nFactura Electrónica\n0000000503\n02/12/2026\n$ 83,300\n\nNotas:\nPor favor, no responda este e-mail.` },
  { tipo: "recibida", banco: "BancoEstado", pagador: "SERV SALUD EJEMPLO HOSP SAN PEDRO G", rut_pagador: R3, monto: 83300, fecha: "2026-12-03", mensaje: "Factura Electrónica N° 503", cuenta_destino: "11223344" });

const santNuevo = (cliente, rut, op, comentario, monto) => `Aviso de Transferencia de Fondos\n\nData Logger Chile Spa, ha recibido una transferencia\n\nEstimado: Data Logger Chile Spa\n\nDe acuerdo con lo instruido por nuestro cliente ${cliente}, le informamos que con Fecha: 04-11-2026 se ha realizado una transferencia de fondos hacia su cuenta del banco BCI / MACHBANK nro. 000-000000-1122334-4.\n\nDetalle de la operación\n\nRut cuenta origen\nTitular cuenta origen\n${rut}\n${cliente.trim()}\nBanco de Origen\nNumero de la operacion\nBANCO SANTANDER (CHILE)\n${op}\nComentario para el destinatario\n${comentario ? comentario + "\n" : ""}\nMonto transferido\n\n04-11-2026\n\n$ ${monto}\n\nNota: Este e-mail es generado de manera automatica, por favor no responda a este mensaje.`;
caso("Santander · aviso nuevo, con comentario", { de: "Santander <mensajeria@santander.cl>", asunto: "Aviso de Transferencia de Fondos", texto: santNuevo("AGRICOLA EJEMPLO LIMITADA ", R1, "20261104120498937519", "PAGO COT-1395", "83.699") },
  { tipo: "recibida", pagador: "AGRICOLA EJEMPLO LIMITADA", rut_pagador: R1, monto: 83699, fecha: "2026-11-04", n_operacion: "20261104120498937519", mensaje: "PAGO COT-1395", cuenta_destino: "11223344" });
caso("Santander · aviso nuevo, sin comentario", { de: "Santander <mensajeria@santander.cl>", asunto: "Aviso de Transferencia de Fondos", texto: santNuevo("SERVICIOS DE INGENIERIA EJEMPLO BIA", R3, "20261203120505269511", "", "113.349") },
  { tipo: "recibida", pagador: "SERVICIOS DE INGENIERIA EJEMPLO BIA", rut_pagador: R3, monto: 113349, n_operacion: "20261203120505269511", mensaje: "", cuenta_destino: "11223344" });

caso("Santander · comprobante (cliente realizó una transferencia)", { de: "Santander <mensajeria@santander.cl>", asunto: "Comprobante Transferencia de fondos",
  texto: "Comprobante\nTransferencia de fondos\n\nEstimado(a) Data logger Chile spa :\n\nTe informamos que, con fecha 06/11/2026, nuestro cliente JUAN ANTONIO SOTO LEON realizó una transferencia a tu cuenta. Este es el detalle:\n\nMonto transferido\n$ 170.910\n\nDatos de destino\nNombre\nData logger Chile spa\nRUT\n77.334.963-0\nBanco\nBanco Crédito e Inversiones\nNº de cuenta\n0-000-11-22334-4\nComentario\n\nAntes de imprimir este correo electrónico, pregúntate si realmente necesitas una copia en papel.\n\nNota: este e-mail es generado de manera automática." },
  { tipo: "recibida", pagador: "JUAN ANTONIO SOTO LEON", rut_pagador: "", monto: 170910, fecha: "2026-11-06", mensaje: "", cuenta_destino: "11223344" });

caso("Itaú · pago de proveedores", { de: "itauofficelink@itau.cl", asunto: "Data Logger Chile SPA, recibiste un Pago de Proveedores",
  texto: "Data Logger Chile SPA, CLINICA EJEMPLO S.A. EJEMPLO te ha emitido un pago por:\n$271.001\nPago de Proveedores\nDetalle del pago\nBanco destino\nBCI\nCuenta destino\n11223344\nFecha de pago\n28/10/2026\nCOT1371\nFecha de transacción\n28/10/2026 - 14:57:54\n¿Necesitas ayuda?\n\n600 6 86 0 8 88" },
  { tipo: "recibida", banco: "Itaú", pagador: "CLINICA EJEMPLO S.A. EJEMPLO", monto: 271001, fecha: "2026-10-28", hora: "14:57", mensaje: "COT1371", cuenta_destino: "11223344" });

caso("Itaú · transferencia a terceros exitosa (Desde / Hacia)", { de: "itauempresas@itau.cl", asunto: "Comprobante de Transferencia a Terceros exitosa", fecha: new Date("2026-10-26T18:36:00Z"),
  texto: "Hola Data Logger Chile Spa\n\nAdjuntamos el detalle de la transferencia a terceros realizada por SEGURIDAD EJEMPLO SPA\n\nMonto de transferencia\n\n$1.047.906\n\nDesde\nCuenta corriente:\n0230000001\nHacia\nCuenta corriente:\n11223344\nDestinatario:\nData Logger Chile Spa\nRUT:\n77.334.963-0\nBanco:\nBCI / MACHBANK\nEmail:\nventas @ elitechchile . cl\nMensaje:\nCompra COT-1372\n\n- Prefiere dispositivos y conexiones seguras para ingresar a Itau.cl" },
  { tipo: "recibida", pagador: "SEGURIDAD EJEMPLO SPA", rut_pagador: "", monto: 1047906, mensaje: "Compra COT-1372", cuenta_destino: "11223344" });

caso("Itaú · personas, con comentario", { de: "itaupersonas@itau.cl", asunto: "Transferencia a Terceros",
  texto: "Estimado(a) Data Logger Chile SpA,\n\nInformamos que con fecha 02-12-2026 11:55:19, nuestro(a) cliente Marco Antonio Rojas Soto, ha instruido una transferencia de fondos con el siguiente detalle:\n\nBanco Destino:\nBci / Machbank\nNumero Cuenta:\n11223344\nTitular Cuenta:\nData Logger Chile SpA\nMonto:\n$300.000\n\nNuestro cliente ha dejado el siguiente comentario:\nPrimer pago COT-1551C Importante: Este email fue generado automaticamente, por favor no responda a este mensaje. Ante cualquier duda, contactese con nuestro cliente.\n\n(Se han omitido los acentos por compatibilidad con diversos servidores de correo)" },
  { tipo: "recibida", pagador: "Marco Antonio Rojas Soto", monto: 300000, fecha: "2026-12-02", hora: "11:55", mensaje: "Primer pago COT-1551C", cuenta_destino: "11223344" });

caso("Banco de Chile · personas («le ha transferido $…»)", { de: "serviciodetransferencias@bancochile.cl", asunto: "Transferencias de Fondos de Ximena Andrea Soto Rojas",
  texto: `Estimado(a) Data Logger Chile Spa\n\nLe informamos que Ximena Andrea Soto Rojas le ha transferido $33.250, el día 20 de octubre de 2026. El detalle puede revisarlo a continuación\n\n----------------------------------------\n\nDatos de la Transferencia\n\nRut\n77.334.963-0\n\nCuenta\n11223344\n\nBanco\nBci Machbank\n\nFecha\n20/10/2026\n\nMonto\n$33.250\n\nID\nTEF_IPE2610200906126141289610\n\nMensaje\n\nPEDIDO EJEMPLO SPA RUT ${R3}\n\nSigue estos consejos para evitar fraudes:\n\n- Nunca te llamaremos solicitando tus claves o información personal.` },
  { tipo: "recibida", pagador: "Ximena Andrea Soto Rojas", rut_pagador: "", monto: 33250, fecha: "2026-10-20", n_operacion: "TEF_IPE2610200906126141289610", mensaje: `PEDIDO EJEMPLO SPA RUT ${R3}`, cuenta_destino: "11223344" });

caso("Santander · aviso nuevo, cuenta sin guiones", { de: "Santander <mensajeria@santander.cl>", asunto: "Aviso de Transferencia de Fondos", texto: santNuevo("COMERCIALIZADORA DE INSUMOS EJEMPLO ENFI", R1, "26102617210496905650", "Cot 1298", "150.000").replace("BCI / MACHBANK nro. 000-000000-1122334-4", "BANCO DE CREDITO E INVERSIONES nro. 000000000011223344") },
  { tipo: "recibida", pagador: "COMERCIALIZADORA DE INSUMOS EJEMPLO ENFI", monto: 150000, n_operacion: "26102617210496905650", mensaje: "Cot 1298", cuenta_destino: "11223344" });

caso("BCI / Mach · recibida", { de: "contacto@bci.cl", asunto: "Aviso de Transferencia de Fondos.",
  texto: "Hola\nData Logger SPA\n\nHas recibido una transferencia de fondos de Arnoldo Antonio Soto Soto hacia tu cuenta del Banco Bci / Mach\n\nDatos de la transferencia\nMonto recibido\n$49.900\nBanco de origen\nBanco Bci / Mach\nFecha de la transferencia\n28/10/2026\nMensaje\nPago OC 10514\nNúmero de comprobante\n1249933624\nContáctanos 600 692 8000" },
  { tipo: "recibida", pagador: "Arnoldo Antonio Soto Soto", rut_pagador: "", monto: 49900, fecha: "2026-10-28", n_operacion: "1249933624", mensaje: "Pago OC 10514" });

caso("Scotiabank · abono de proveedores", { de: "notificaciones@scotiabank.cl", asunto: "Notificacion - Pago Beneficiario",
  texto: "Abono de PROVEEDORES\n\nHola DATA LOGGER CHILE SPA:\n\nInformamos que nuestro Cliente FRUTAS EJEMPLO CHILE SPA, ha instruido un abono en cuenta corriente otro banco con fecha de pago 23 de Octubre de 2026 según el siguiente detalle.\n\nMonto\n$79.673\nDetalle Operación:\nCuenta Destino:\n11223344\nRUT:\n77.334.963-0\nBanco Destino:\nBANCO BCI/MACHBANK" },
  { tipo: "recibida", banco: "Scotiabank", pagador: "FRUTAS EJEMPLO CHILE SPA", rut_pagador: "", monto: 79673, fecha: "2026-10-23", mensaje: "", cuenta_destino: "11223344" });

caso("BCI · publicidad (no es un aviso)", { de: "novedades@bci.cl", asunto: "Conoce los beneficios de tu tarjeta", texto: "Nuevos beneficios\nDescuentos en restaurantes todo diciembre." }, { tipo: "otro" });

const NOMBRES = ["Data Logger Chile SpA", "Elitech"];
for (const c of casos) {
  test(`aviso de banco: ${c.nombre}`, () => {
    const r = leerAviso(c.entrada, { rutPropios: PROPIOS, nombresPropios: NOMBRES });
    if (!("tipo" in c.esperado)) c.esperado.tipo = "recibida";
    const got = Object.fromEntries(Object.keys(c.esperado).map((k) => [k, r[k]]));
    expect(got).toEqual(c.esperado);
  });
}

test("utilidades de texto y de bancos", () => {
  expect(bancoDe("Itau <itauempresas@itau.cl>")).toBe("Itaú");
  expect(bancoDe("ventas@frigorifico.cl")).toBeNull();
  expect(leerMonto("350.000,00")).toBe(350000);
  expect(leerMonto("55,850")).toBe(55850);
  expect(leerMonto("1484942")).toBe(1484942);
  expect(rutValido("77334963", "0")).toBe(true);
  expect(normalizar("Cotización Ñandú")).toBe("cotizacion nandu");
  expect(asuntoBase("RE: RV: Fwd: COT-1553C Elitech")).toBe("cot-1553c elitech");
  const be = textoLimpio({ text: planoBE, html: htmlBE });
  expect(/<|style|padding/.test(be)).toBe(false);
  expect(textoLimpio({ text: "banco ItaÃº y &iexcl;Hola! N&deg; 5" })).toContain("Itaú y ¡Hola! N° 5");
  expect(htmlATexto("<ul><li>uno</li><li>dos &amp; tres</li></ul><p>fin<br>ya</p>")).toBe("- uno\n- dos & tres\nfin\nya");
  const sc = sinCita("Estimado Nicolas\nAdjunto orden de compra y comprobante.\nAtte.\nDe: ventas <ventas@elitechchile.cl>\nEnviado el: jueves, 3 de diciembre de 2026 12:53\nPara: bodega\nAsunto: COT\n\nEstimado Michel…");
  expect(sc.texto).toBe("Estimado Nicolas\nAdjunto orden de compra y comprobante.\nAtte.");
  expect(sc.cita_omitida).toBe(true);
  expect(sinCita("Hola\nEl mié, 2 dic 2026 a la(s) 3:12 p.m., ventas (ventas@x.cl) escribió:\n> Estimado").texto).toBe("Hola");
  expect(sinCita("Gracias. De: ventas <v@x.cl> Enviado el: lunes Para: y").texto).toBe("Gracias.");
});
