// ARCHIVO GENERADO por tools/gen_office_dispatch.py: no se edita a mano.
// Modo oficina: el computador central atiende con sus propios comandos las operaciones que le pide
// otro computador de la red, con el usuario que entró desde allá (ver office.rs).

use crate::commands::CommandError;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime};

fn arg<T: DeserializeOwned>(args: &Value, name: &str) -> Result<T, CommandError> {
    serde_json::from_value(args.get(name).cloned().unwrap_or(Value::Null)).map_err(|e| {
        crate::commands::CommandError::validation(format!("dato «{name}» inválido: {e}"))
    })
}

fn reply<T: Serialize>(v: T) -> Result<Value, CommandError> {
    serde_json::to_value(v).map_err(|e| crate::commands::CommandError::validation(e.to_string()))
}

/// Por qué un comando no se atiende desde otro computador (`None` = sí se atiende).
pub fn not_served(cmd: &str) -> Option<&'static str> {
    Some(match cmd {
        "app_info" => "ventana",
        "create_company" => "negocio",
        "open_company" => "negocio",
        "login" => "sesion",
        "logout" => "sesion",
        "recover_key" => "negocio",
        "add_attachment" => "archivo",
        "export_attachment" => "archivo",
        "create_backup" => "central",
        "restore_backup" => "central",
        "save_report_file" => "archivo",
        "launch_company" => "ventana",
        "open_new_window" => "ventana",
        "set_window_title" => "ventana",
        "window_attention" => "ventana",
        "ml_save_app" => "central",
        "ml_connect" => "central",
        "ml_wait" => "central",
        "ml_finish" => "central",
        "ml_disconnect" => "central",
        "sync_status" => "conexion",
        "sync_enable" => "conexion",
        "sync_pair_start" => "conexion",
        "sync_pair_cancel" => "conexion",
        "sync_revoke" => "conexion",
        "sync_join" => "conexion",
        "sync_now" => "conexion",
        "office_status" => "conexion",
        "office_join" => "conexion",
        "office_login" => "conexion",
        "office_logout" => "conexion",
        "office_forget" => "conexion",
        "office_call" => "conexion",
        "office_agent_view" => "conexion",
        "office_agent_set" => "conexion",
        "office_update_check" => "conexion",
        "office_update_apply" => "conexion",
        "office_update_restart" => "conexion",
        "save_access" => "central",
        "signing_key_status" => "central",
        "save_signing_key" => "central",
        "delete_signing_key" => "central",
        "woo_connect" => "central",
        "woo_disconnect" => "central",
        "mail_save" => "central",
        "mail_disconnect" => "central",
        "mail_test" => "central",
        "mail_inbox_attachment" => "central",
        "assistant_status" => "central",
        "assistant_save" => "central",
        "assistant_save_persona" => "central",
        "assistant_disconnect" => "central",
        "assistant_notes" => "central",
        "assistant_notes_save" => "central",
        "assistant_note_propose" => "central",
        "assistant_note_write" => "central",
        "assistant_note_forget" => "central",
        "assistant_note_resolve" => "central",
        "assistant_chat_save" => "central",
        "assistant_chats" => "central",
        "assistant_chat" => "central",
        "assistant_chat_delete" => "central",
        "assistant_recall" => "central",
        "assistant_history" => "central",
        "assistant_procedures" => "central",
        "assistant_procedure_save" => "central",
        "assistant_procedure_delete" => "central",
        "assistant_pass_start" => "central",
        "assistant_pass_save" => "central",
        "assistant_passes" => "central",
        "auto_reply_board" => "central",
        "auto_reply_settings" => "central",
        "auto_reply_settings_save" => "central",
        "auto_reply_due" => "central",
        "auto_reply_known" => "central",
        "auto_reply_open" => "central",
        "auto_reply_save" => "central",
        "auto_reply_send" => "central",
        "auto_reply_resolve" => "central",
        "auto_reply_judge" => "central",
        "training_export" => "central",
        "shift_settings" => "central",
        "shift_settings_save" => "central",
        "shift_due" => "central",
        "assistant_message" => "central",
        "assistant_test" => "central",
        "assistant_usage" => "central",
        "assistant_facts" => "central",
        "assistant_brief_today" => "central",
        "assistant_brief" => "central",
        "ia_status" => "central",
        "ia_save" => "central",
        "ia_disconnect" => "central",
        "ia_test" => "central",
        "ia_ask" => "central",
        "ia_run" => "central",
        "ia_export_file" => "central",
        "agent_call_begin" => "central",
        "agent_call_end" => "central",
        "agent_calls" => "central",
        "agent_delegation" => "central",
        "agent_delegation_set" => "central",
        "approval_request" => "central",
        "approval_out" => "central",
        "approvals_revoke_all" => "central",
        "assistant_budget" => "central",
        "wsp_status" => "central",
        "wsp_save" => "central",
        "wsp_plan" => "central",
        "wsp_record" => "central",
        "auto_run" => "central",
        "sii_save_setup" => "central",
        "sii_load_certificate" => "archivo",
        "sii_load_caf" => "archivo",
        "sii_export_xml" => "archivo",
        "sii_libro_export_xml" => "archivo",
        "sii_save_pdf" => "central",
        "sii_intercambio_leer" => "archivo",
        "sii_intercambio_responder" => "archivo",
        "export_customer_folder" => "archivo",
        "export_lre" => "archivo",
        "browser_info" => "central",
        "browser_save_settings" => "central",
        "browser_grant" => "central",
        "browser_readers" => "central",
        "browser_save_reader" => "central",
        "browser_delete_reader" => "central",
        "browser_open" => "central",
        "browser_state" => "central",
        "browser_read" => "central",
        "browser_act" => "central",
        "browser_save_file" => "central",
        "browser_login" => "central",
        "browser_sign" => "central",
        "browser_upload" => "central",
        "browser_close" => "central",
        "browser_cover" => "central",
        "doc_folders" => "central",
        "doc_folders_save" => "central",
        "doc_list" => "central",
        "doc_read" => "central",
        "agent_settings" => "central",
        "agent_update" => "central",
        "agent_reply" => "central",
        "agent_connect_claude" => "central",
        "agent_restart_claude" => "central",
        "agent_use_extension" => "central",
        _ => return None,
    })
}

/// Ejecuta el comando `cmd` con sus datos (los mismos que envía la interfaz).
pub fn dispatch<R: Runtime>(
    app: &AppHandle<R>,
    cmd: &str,
    args: Value,
) -> Result<Value, CommandError> {
    match cmd {
        "session_info" => reply(crate::commands::session_info(
            app.state::<crate::commands::AppState>(),
        )?),
        "business" => reply(crate::commands::business(
            app.state::<crate::commands::AppState>(),
        )?),
        "update_business" => reply(crate::commands::update_business(
            app.state::<crate::commands::AppState>(),
            arg(&args, "patch")?,
        )?),
        "security" => reply(crate::commands::security(
            app.state::<crate::commands::AppState>(),
        )?),
        "update_security" => reply(crate::commands::update_security(
            app.state::<crate::commands::AppState>(),
            arg(&args, "settings")?,
        )?),
        "list_users" => reply(crate::commands::list_users(
            app.state::<crate::commands::AppState>(),
        )?),
        "roles" => reply(crate::commands::roles(
            app.state::<crate::commands::AppState>(),
        )?),
        "create_user" => reply(crate::commands::create_user(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "update_user" => reply(crate::commands::update_user(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "patch")?,
        )?),
        "set_password" => reply(crate::commands::set_password(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "password")?,
        )?),
        "update_role_permissions" => reply(crate::commands::update_role_permissions(
            app.state::<crate::commands::AppState>(),
            arg(&args, "role")?,
            arg(&args, "permissions")?,
        )?),
        "sequences" => reply(crate::commands::sequences(
            app.state::<crate::commands::AppState>(),
        )?),
        "update_sequence" => reply(crate::commands::update_sequence(
            app.state::<crate::commands::AppState>(),
            arg(&args, "docType")?,
            arg(&args, "prefix")?,
            arg(&args, "nextNumber")?,
            arg(&args, "width")?,
        )?),
        "currencies" => reply(crate::commands::currencies(
            app.state::<crate::commands::AppState>(),
        )?),
        "rates" => reply(crate::commands::rates(
            app.state::<crate::commands::AppState>(),
            arg(&args, "currency")?,
        )?),
        "set_rate" => reply(crate::commands::set_rate(
            app.state::<crate::commands::AppState>(),
            arg(&args, "currency")?,
            arg(&args, "date")?,
            arg(&args, "rateE6")?,
            arg(&args, "note")?,
        )?),
        "list_attachments" => reply(crate::commands::list_attachments(
            app.state::<crate::commands::AppState>(),
            arg(&args, "query")?,
            arg(&args, "link")?,
        )?),
        "attachment_preview" => reply(crate::commands::attachment_preview(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "archive_attachment" => reply(crate::commands::archive_attachment(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "reason")?,
        )?),
        "add_customer" => reply(crate::commands::add_customer(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "search_customers" => reply(crate::commands::search_customers(
            app.state::<crate::commands::AppState>(),
            arg(&args, "query")?,
        )?),
        "global_search" => reply(crate::commands::global_search(
            app.state::<crate::commands::AppState>(),
            arg(&args, "query")?,
        )?),
        "audit_log" => reply(crate::commands::audit_log(
            app.state::<crate::commands::AppState>(),
            arg(&args, "query")?,
            arg(&args, "beforeId")?,
        )?),
        "verify_audit" => reply(crate::commands::verify_audit(
            app.state::<crate::commands::AppState>(),
        )?),
        "search_products" => reply(crate::commands::search_products(
            app.state::<crate::commands::AppState>(),
            arg(&args, "query")?,
        )?),
        "add_product" => reply(crate::commands::add_product(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "customer" => reply(crate::commands::customer(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "list_quotes" => reply(crate::commands::list_quotes(
            app.state::<crate::commands::AppState>(),
            arg(&args, "query")?,
        )?),
        "quote" => reply(crate::commands::quote(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "save_quote" => reply(crate::commands::save_quote(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
            arg(&args, "uid")?,
        )?),
        "set_quote_status" => reply(crate::commands::set_quote_status(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "status")?,
        )?),
        "convert_quote" => reply(crate::commands::convert_quote(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "list_sales" => reply(crate::commands::list_sales(
            app.state::<crate::commands::AppState>(),
            arg(&args, "filter")?,
        )?),
        "sale" => reply(crate::commands::sale(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "save_sale" => reply(crate::commands::save_sale(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
            arg(&args, "uid")?,
        )?),
        "effect_sale" => reply(crate::commands::effect_sale(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "input")?,
        )?),
        "sale_guide_status" => reply(crate::commands::sale_guide_status(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "sale_invoice_from_guide" => reply(crate::commands::sale_invoice_from_guide(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "input")?,
        )?),
        "register_payment" => reply(crate::commands::register_payment(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "amountMinor")?,
            arg(&args, "method")?,
            arg(&args, "date")?,
            arg(&args, "accountUid")?,
        )?),
        "mark_documented" => reply(crate::commands::mark_documented(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "reference")?,
        )?),
        "import_historical_sales" => reply(crate::commands::import_historical_sales(
            app.state::<crate::commands::AppState>(),
            arg(&args, "items")?,
        )?),
        "set_documentation_not_applicable" => {
            reply(crate::commands::set_documentation_not_applicable(
                app.state::<crate::commands::AppState>(),
                arg(&args, "uid")?,
            )?)
        }
        "void_sale" => reply(crate::commands::void_sale(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "reason")?,
            arg(&args, "money")?,
        )?),
        "find_sale" => reply(crate::commands::find_sale(
            app.state::<crate::commands::AppState>(),
            arg(&args, "reference")?,
        )?),
        "customer_balances" => reply(crate::commands::customer_balances(
            app.state::<crate::commands::AppState>(),
            arg(&args, "customerUid")?,
            arg(&args, "all")?,
        )?),
        "settle_void_money" => reply(crate::commands::settle_void_money(
            app.state::<crate::commands::AppState>(),
            arg(&args, "saleUid")?,
            arg(&args, "money")?,
        )?),
        "apply_customer_balance" => reply(crate::commands::apply_customer_balance(
            app.state::<crate::commands::AppState>(),
            arg(&args, "creditUid")?,
            arg(&args, "saleUid")?,
            arg(&args, "amountMinor")?,
        )?),
        "refund_customer_balance" => reply(crate::commands::refund_customer_balance(
            app.state::<crate::commands::AppState>(),
            arg(&args, "creditUid")?,
            arg(&args, "input")?,
        )?),
        "credit_notes" => reply(crate::commands::credit_notes(
            app.state::<crate::commands::AppState>(),
            arg(&args, "saleUid")?,
        )?),
        "credit_notes_pending" => reply(crate::commands::credit_notes_pending(
            app.state::<crate::commands::AppState>(),
        )?),
        "register_credit_note" => reply(crate::commands::register_credit_note(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "reopen_sale" => reply(crate::commands::reopen_sale(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "reason")?,
        )?),
        "update_product" => reply(crate::commands::update_product(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "patch")?,
        )?),
        "product_categories" => reply(crate::commands::product_categories(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_category" => reply(crate::commands::save_category(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "name")?,
        )?),
        "delete_category" => reply(crate::commands::delete_category(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "assign_category" => reply(crate::commands::assign_category(
            app.state::<crate::commands::AppState>(),
            arg(&args, "productUids")?,
            arg(&args, "categoryUid")?,
        )?),
        "remove_product_category" => reply(crate::commands::remove_product_category(
            app.state::<crate::commands::AppState>(),
            arg(&args, "productUid")?,
            arg(&args, "categoryUid")?,
        )?),
        "reference_kinds" => reply(crate::commands::reference_kinds(
            app.state::<crate::commands::AppState>(),
        )?),
        "add_reference_kind" => reply(crate::commands::add_reference_kind(
            app.state::<crate::commands::AppState>(),
            arg(&args, "label")?,
        )?),
        "archive_reference_kind" => reply(crate::commands::archive_reference_kind(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
        )?),
        "report_catalog" => reply(crate::commands::report_catalog(
            app.state::<crate::commands::AppState>(),
        )?),
        "report" => reply(crate::commands::report(
            app.state::<crate::commands::AppState>(),
            arg(&args, "params")?,
        )?),
        "promotions" => reply(crate::commands::promotions(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_promotion" => reply(crate::commands::save_promotion(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "input")?,
        )?),
        "set_promotion_active" => reply(crate::commands::set_promotion_active(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "active")?,
        )?),
        "delete_promotion" => reply(crate::commands::delete_promotion(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "shipments" => reply(crate::commands::shipments(
            app.state::<crate::commands::AppState>(),
            arg(&args, "saleUid")?,
        )?),
        "desk_orders" => reply(crate::commands::desk_orders(
            app.state::<crate::commands::AppState>(),
            arg(&args, "days")?,
        )?),
        "desk_notice" => reply(crate::commands::desk_notice(
            app.state::<crate::commands::AppState>(),
            arg(&args, "saleUid")?,
        )?),
        "desk_mark_notified" => reply(crate::commands::desk_mark_notified(
            app.state::<crate::commands::AppState>(),
            arg(&args, "saleUid")?,
            arg(&args, "via")?,
        )?),
        "desk_pickup" => reply(crate::commands::desk_pickup(
            app.state::<crate::commands::AppState>(),
            arg(&args, "saleUid")?,
        )?),
        "save_shipment" => reply(crate::commands::save_shipment(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "input")?,
        )?),
        "void_shipment" => reply(crate::commands::void_shipment(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "reason")?,
        )?),
        "ship_rules" => reply(crate::commands::ship_rules(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_ship_rules" => reply(crate::commands::save_ship_rules(
            app.state::<crate::commands::AppState>(),
            arg(&args, "rules")?,
        )?),
        "ship_check" => reply(crate::commands::ship_check(
            app.state::<crate::commands::AppState>(),
            arg(&args, "saleUid")?,
        )?),
        "ml_status" => reply(crate::ml::ml_status(
            app.state::<crate::commands::AppState>(),
        )?),
        "ml_sync" => reply(tauri::async_runtime::block_on(crate::ml::ml_sync(
            app.state::<crate::commands::AppState>(),
            arg(&args, "from")?,
        ))?),
        "ml_orders" => reply(crate::ml::ml_orders(
            app.state::<crate::commands::AppState>(),
            arg(&args, "limit")?,
        )?),
        "ml_register_manual" => reply(crate::ml::ml_register_manual(
            app.state::<crate::commands::AppState>(),
            arg(&args, "orders")?,
        )?),
        "ml_link_item" => reply(crate::ml::ml_link_item(
            app.state::<crate::commands::AppState>(),
            arg(&args, "itemId")?,
            arg(&args, "variationId")?,
            arg(&args, "productUid")?,
            arg(&args, "title")?,
        )?),
        "ml_links" => reply(crate::ml::ml_links(
            app.state::<crate::commands::AppState>(),
        )?),
        "ml_link_sku" => reply(crate::ml::ml_link_sku(
            app.state::<crate::commands::AppState>(),
            arg(&args, "sku")?,
            arg(&args, "productUid")?,
        )?),
        "quote_doc_settings" => reply(crate::quotedoc::quote_doc_settings(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_quote_doc_settings" => reply(crate::quotedoc::save_quote_doc_settings(
            app.state::<crate::commands::AppState>(),
            arg(&args, "settings")?,
        )?),
        "quote_numbering" => reply(crate::quotedoc::quote_numbering(
            app.state::<crate::commands::AppState>(),
        )?),
        "quote_terms" => reply(crate::quotedoc::quote_terms(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "save_quote_terms" => reply(crate::quotedoc::save_quote_terms(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "terms")?,
        )?),
        "save_quote_pdf" => reply(crate::quotedoc::save_quote_pdf(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "data")?,
        )?),
        "accesses" => reply(crate::access::accesses(
            app.state::<crate::commands::AppState>(),
        )?),
        "delete_access" => reply(crate::access::delete_access(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "woo_status" => reply(crate::woo::woo_status(
            app.state::<crate::commands::AppState>(),
        )?),
        "woo_sync" => reply(tauri::async_runtime::block_on(crate::woo::woo_sync(
            app.state::<crate::commands::AppState>(),
            arg(&args, "from")?,
        ))?),
        "woo_orders" => reply(crate::woo::woo_orders(
            app.state::<crate::commands::AppState>(),
            arg(&args, "limit")?,
        )?),
        "woo_push" => reply(tauri::async_runtime::block_on(crate::woo::woo_push(
            app.state::<crate::commands::AppState>(),
            arg(&args, "stock")?,
            arg(&args, "prices")?,
            arg(&args, "apply")?,
        ))?),
        "woo_catalog" => reply(tauri::async_runtime::block_on(crate::woo::woo_catalog(
            app.state::<crate::commands::AppState>(),
        ))?),
        "woo_save_equivalence" => reply(crate::woo::woo_save_equivalence(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "mail_status" => reply(crate::mail::mail_status(
            app.state::<crate::commands::AppState>(),
        )?),
        "mail_presets" => reply(crate::mail::mail_presets()),
        "mail_templates" => reply(crate::mail::mail_templates(
            app.state::<crate::commands::AppState>(),
        )?),
        "mail_save_templates" => reply(crate::mail::mail_save_templates(
            app.state::<crate::commands::AppState>(),
            arg(&args, "templates")?,
        )?),
        "mail_draft" => reply(crate::mail::mail_draft(
            app.state::<crate::commands::AppState>(),
            arg(&args, "kind")?,
            arg(&args, "reference")?,
        )?),
        "mail_send" => reply(tauri::async_runtime::block_on(crate::mail::mail_send(
            app.state::<crate::commands::AppState>(),
            arg(&args, "draft")?,
        ))?),
        "mail_schedule" => reply(crate::mail::mail_schedule(
            app.state::<crate::commands::AppState>(),
            arg(&args, "draft")?,
            arg(&args, "sendAt")?,
        )?),
        "mail_scheduled" => reply(crate::mail::mail_scheduled(
            app.state::<crate::commands::AppState>(),
            arg(&args, "all")?,
        )?),
        "mail_cancel_scheduled" => reply(crate::mail::mail_cancel_scheduled(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "mail_signatures" => reply(crate::mail::mail_signatures(
            app.state::<crate::commands::AppState>(),
        )?),
        "mail_save_signature" => reply(crate::mail::mail_save_signature(
            app.state::<crate::commands::AppState>(),
            arg(&args, "username")?,
            arg(&args, "text")?,
            arg(&args, "html")?,
        )?),
        "mail_log" => reply(crate::mail::mail_log(
            app.state::<crate::commands::AppState>(),
            arg(&args, "customerUid")?,
            arg(&args, "limit")?,
        )?),
        "mail_inbox" => reply(tauri::async_runtime::block_on(crate::mail::mail_inbox(
            app.state::<crate::commands::AppState>(),
            arg(&args, "ask")?,
        ))?),
        "mail_inbox_account_save" => reply(crate::mail::mail_inbox_account_save(
            app.state::<crate::commands::AppState>(),
            arg(&args, "account")?,
        )?),
        "mail_inbox_account_delete" => reply(crate::mail::mail_inbox_account_delete(
            app.state::<crate::commands::AppState>(),
            arg(&args, "email")?,
        )?),
        "library_list" => reply(crate::mail::library_list(
            app.state::<crate::commands::AppState>(),
            arg(&args, "kind")?,
        )?),
        "library_save" => reply(crate::mail::library_save(
            app.state::<crate::commands::AppState>(),
            arg(&args, "item")?,
        )?),
        "library_approve" => reply(crate::mail::library_approve(
            app.state::<crate::commands::AppState>(),
            arg(&args, "name")?,
            arg(&args, "approved")?,
        )?),
        "library_approve_reply" => reply(crate::mail::library_approve_reply(
            app.state::<crate::commands::AppState>(),
            arg(&args, "name")?,
            arg(&args, "approved")?,
        )?),
        "library_delete" => reply(crate::mail::library_delete(
            app.state::<crate::commands::AppState>(),
            arg(&args, "kind")?,
            arg(&args, "name")?,
        )?),
        "reply_examples_add" => reply(crate::equipo::reply_examples_add(
            app.state::<crate::commands::AppState>(),
            arg(&args, "examples")?,
        )?),
        "reply_examples_find" => reply(crate::equipo::reply_examples_find(
            app.state::<crate::commands::AppState>(),
            arg(&args, "text")?,
            arg(&args, "contact")?,
            arg(&args, "channel")?,
            arg(&args, "limit")?,
        )?),
        "reply_examples_list" => reply(crate::equipo::reply_examples_list(
            app.state::<crate::commands::AppState>(),
            arg(&args, "limit")?,
        )?),
        "reply_examples_count" => reply(crate::equipo::reply_examples_count(
            app.state::<crate::commands::AppState>(),
        )?),
        "reply_examples_clear" => reply(crate::equipo::reply_examples_clear(
            app.state::<crate::commands::AppState>(),
        )?),
        "growth_settings" => reply(crate::equipo::growth_settings(
            app.state::<crate::commands::AppState>(),
        )?),
        "growth_settings_save" => reply(crate::equipo::growth_settings_save(
            app.state::<crate::commands::AppState>(),
            arg(&args, "settings")?,
        )?),
        "opportunities" => reply(crate::equipo::opportunities(
            app.state::<crate::commands::AppState>(),
            arg(&args, "all")?,
        )?),
        "prospects" => reply(crate::equipo::prospects(
            app.state::<crate::commands::AppState>(),
            arg(&args, "status")?,
            arg(&args, "query")?,
            arg(&args, "limit")?,
        )?),
        "prospect_save" => reply(crate::equipo::prospect_save(
            app.state::<crate::commands::AppState>(),
            arg(&args, "prospect")?,
        )?),
        "prospect_move" => reply(crate::equipo::prospect_move(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "status")?,
            arg(&args, "note")?,
            arg(&args, "nextOn")?,
        )?),
        "team_board" => reply(crate::equipo::team_board(
            app.state::<crate::commands::AppState>(),
            arg(&args, "onlyOpen")?,
            arg(&args, "limit")?,
        )?),
        "team_note_send" => reply(crate::equipo::team_note_send(
            app.state::<crate::commands::AppState>(),
            arg(&args, "to")?,
            arg(&args, "text")?,
            arg(&args, "about")?,
        )?),
        "team_notes_read" => reply(crate::equipo::team_notes_read(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uids")?,
        )?),
        "team_note_done" => reply(crate::equipo::team_note_done(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "done")?,
        )?),
        "bank_square" => reply(crate::equipo::bank_square(
            app.state::<crate::commands::AppState>(),
            arg(&args, "accountUid")?,
        )?),
        "ia_proposals" => reply(crate::assistant::ia_proposals(
            app.state::<crate::commands::AppState>(),
            arg(&args, "status")?,
            arg(&args, "limit")?,
        )?),
        "ia_resolve" => reply(crate::assistant::ia_resolve(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "decision")?,
        )?),
        "ia_summary" => reply(crate::assistant::ia_summary(
            app.state::<crate::commands::AppState>(),
            arg(&args, "days")?,
        )?),
        "ia_ficha" => reply(crate::assistant::ia_ficha(
            app.state::<crate::commands::AppState>(),
        )?),
        "agents_overview" => reply(crate::agentes::agents_overview(
            app.state::<crate::commands::AppState>(),
        )?),
        "agents_policy_set" => reply(crate::agentes::agents_policy_set(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "agents_pause" => reply(crate::agentes::agents_pause(
            app.state::<crate::commands::AppState>(),
            arg(&args, "paused")?,
        )?),
        "agents_profile_set" => reply(crate::agentes::agents_profile_set(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "agents_out_wait" => reply(crate::agentes::agents_out_wait(
            app.state::<crate::commands::AppState>(),
        )?),
        "agents_approvals" => reply(crate::agentes::agents_approvals(
            app.state::<crate::commands::AppState>(),
            arg(&args, "onlyPending")?,
        )?),
        "agents_approval_decide" => reply(tauri::async_runtime::block_on(
            crate::agentes::agents_approval_decide(
                app.state::<crate::commands::AppState>(),
                arg(&args, "id")?,
                arg(&args, "approve")?,
                arg(&args, "note")?,
            ),
        )?),
        "mission_create" => reply(tauri::async_runtime::block_on(
            crate::agentes::mission_create(
                app.state::<crate::commands::AppState>(),
                arg(&args, "template")?,
                arg(&args, "params")?,
                arg(&args, "shadow")?,
            ),
        )?),
        "mission_get" => reply(crate::agentes::mission_get(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
        )?),
        "missions_list" => reply(crate::agentes::missions_list(
            app.state::<crate::commands::AppState>(),
            arg(&args, "onlyActive")?,
        )?),
        "mission_run" => reply(tauri::async_runtime::block_on(
            crate::agentes::mission_run(
                app.state::<crate::commands::AppState>(),
                arg(&args, "id")?,
            ),
        )?),
        "mission_cancel" => reply(crate::agentes::mission_cancel(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
            arg(&args, "note")?,
        )?),
        "mission_pause" => reply(crate::agentes::mission_pause(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
            arg(&args, "paused")?,
        )?),
        "mission_effects" => reply(crate::agentes::mission_effects(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
        )?),
        "mission_effect_resolve" => reply(tauri::async_runtime::block_on(
            crate::agentes::mission_effect_resolve(
                app.state::<crate::commands::AppState>(),
                arg(&args, "effectId")?,
                arg(&args, "happened")?,
            ),
        )?),
        "agents_tick" => reply(tauri::async_runtime::block_on(
            crate::agentes::agents_tick(app.state::<crate::commands::AppState>()),
        )?),
        "agents_events" => reply(crate::agentes::agents_events(
            app.state::<crate::commands::AppState>(),
            arg(&args, "onlyNew")?,
        )?),
        "agents_event_take" => reply(tauri::async_runtime::block_on(
            crate::agentes::agents_event_take(
                app.state::<crate::commands::AppState>(),
                arg(&args, "id")?,
            ),
        )?),
        "agents_event_dismiss" => reply(crate::agentes::agents_event_dismiss(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
        )?),
        "goals_list" => reply(crate::agentes::goals_list(
            app.state::<crate::commands::AppState>(),
            arg(&args, "archived")?,
        )?),
        "goal_save" => reply(crate::agentes::goal_save(
            app.state::<crate::commands::AppState>(),
            arg(&args, "goal")?,
        )?),
        "goal_archive" => reply(crate::agentes::goal_archive(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "memory_list" => reply(crate::agentes::memory_list(
            app.state::<crate::commands::AppState>(),
            arg(&args, "status")?,
            arg(&args, "topic")?,
        )?),
        "memory_search" => reply(crate::agentes::memory_search(
            app.state::<crate::commands::AppState>(),
            arg(&args, "query")?,
            arg(&args, "limit")?,
        )?),
        "memory_add" => reply(crate::agentes::memory_add(
            app.state::<crate::commands::AppState>(),
            arg(&args, "item")?,
        )?),
        "memory_correct" => reply(crate::agentes::memory_correct(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "item")?,
        )?),
        "memory_resolve" => reply(crate::agentes::memory_resolve(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "accept")?,
        )?),
        "memory_retire" => reply(crate::agentes::memory_retire(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "followup_template" => reply(crate::agentes::followup_template(
            app.state::<crate::commands::AppState>(),
        )?),
        "followup_template_save" => reply(crate::agentes::followup_template_save(
            app.state::<crate::commands::AppState>(),
            arg(&args, "template")?,
        )?),
        "collect_round" => reply(crate::auto::collect_round(
            app.state::<crate::commands::AppState>(),
        )?),
        "collect_save_settings" => reply(crate::auto::collect_save_settings(
            app.state::<crate::commands::AppState>(),
            arg(&args, "settings")?,
        )?),
        "collect_send" => reply(tauri::async_runtime::block_on(crate::auto::collect_send(
            app.state::<crate::commands::AppState>(),
            arg(&args, "customerUids")?,
        ))?),
        "digest_preview" => reply(crate::auto::digest_preview(
            app.state::<crate::commands::AppState>(),
        )?),
        "digest_save_settings" => reply(crate::auto::digest_save_settings(
            app.state::<crate::commands::AppState>(),
            arg(&args, "settings")?,
        )?),
        "digest_send" => reply(tauri::async_runtime::block_on(crate::auto::digest_send(
            app.state::<crate::commands::AppState>(),
        ))?),
        "sales_goal" => reply(crate::auto::sales_goal(
            app.state::<crate::commands::AppState>(),
        )?),
        "recurring_sales" => reply(crate::auto::recurring_sales(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_recurring_sale" => reply(crate::auto::save_recurring_sale(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
            arg(&args, "uid")?,
        )?),
        "delete_recurring_sale" => reply(crate::auto::delete_recurring_sale(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "recurring_run_now" => reply(tauri::async_runtime::block_on(
            crate::auto::recurring_run_now(
                app.state::<crate::commands::AppState>(),
                arg(&args, "uid")?,
            ),
        )?),
        "bank_rules" => reply(crate::auto::bank_rules(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_bank_rule" => reply(crate::auto::save_bank_rule(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
            arg(&args, "uid")?,
        )?),
        "delete_bank_rule" => reply(crate::auto::delete_bank_rule(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "serials" => reply(crate::auto::serials(
            app.state::<crate::commands::AppState>(),
            arg(&args, "filter")?,
        )?),
        "save_serial" => reply(crate::auto::save_serial(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
            arg(&args, "uid")?,
        )?),
        "add_serials" => reply(crate::auto::add_serials(
            app.state::<crate::commands::AppState>(),
            arg(&args, "productUid")?,
            arg(&args, "serials")?,
        )?),
        "assign_serials" => reply(crate::auto::assign_serials(
            app.state::<crate::commands::AppState>(),
            arg(&args, "saleUid")?,
            arg(&args, "serialUids")?,
        )?),
        "release_serial" => reply(crate::auto::release_serial(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "delete_serial" => reply(crate::auto::delete_serial(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "sii_start_import" => reply(crate::auto::sii_start_import(
            app.state::<crate::commands::AppState>(),
            arg(&args, "files")?,
        )?),
        "sii_status" => reply(crate::sii::sii_status(
            app.state::<crate::commands::AppState>(),
        )?),
        "sii_test_connection" => reply(tauri::async_runtime::block_on(
            crate::sii::sii_test_connection(app.state::<crate::commands::AppState>()),
        )?),
        "sii_issue" => reply(crate::sii::sii_issue(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "sii_documents" => reply(crate::sii::sii_documents(
            app.state::<crate::commands::AppState>(),
            arg(&args, "limit")?,
        )?),
        "sii_send" => reply(tauri::async_runtime::block_on(crate::sii::sii_send(
            app.state::<crate::commands::AppState>(),
            arg(&args, "ids")?,
        ))?),
        "sii_check" => reply(tauri::async_runtime::block_on(crate::sii::sii_check(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
        ))?),
        "sii_xml_draft" => reply(crate::sii::sii_xml_draft(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
        )?),
        "sii_set_casilla" => reply(crate::sii::sii_set_casilla(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
            arg(&args, "emails")?,
        )?),
        "sii_claims" => reply(tauri::async_runtime::block_on(crate::sii::sii_claims(
            app.state::<crate::commands::AppState>(),
            arg(&args, "ids")?,
        ))?),
        "sii_libro_create" => reply(crate::sii::sii_libro_create(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "sii_libros" => reply(crate::sii::sii_libros(
            app.state::<crate::commands::AppState>(),
        )?),
        "sii_libro_send" => reply(tauri::async_runtime::block_on(crate::sii::sii_libro_send(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
        ))?),
        "sii_libro_check" => reply(tauri::async_runtime::block_on(
            crate::sii::sii_libro_check(
                app.state::<crate::commands::AppState>(),
                arg(&args, "id")?,
            ),
        )?),
        "sii_document_print" => reply(crate::sii::sii_document_print(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
        )?),
        "sii_pdf_folder" => reply(crate::sii::sii_pdf_folder(
            app.state::<crate::commands::AppState>(),
        )?),
        "sii_set_pdf_folder" => reply(crate::sii::sii_set_pdf_folder(
            app.state::<crate::commands::AppState>(),
            arg(&args, "folder")?,
        )?),
        "sii_pdf_pending" => reply(crate::sii::sii_pdf_pending(
            app.state::<crate::commands::AppState>(),
        )?),
        "sii_awaiting_status" => reply(crate::sii::sii_awaiting_status(
            app.state::<crate::commands::AppState>(),
        )?),
        "sii_sale_draft" => reply(crate::sii::sii_sale_draft(
            app.state::<crate::commands::AppState>(),
            arg(&args, "saleUid")?,
        )?),
        "pending_dispatches" => reply(crate::commands::pending_dispatches(
            app.state::<crate::commands::AppState>(),
        )?),
        "dispatch_items" => reply(crate::commands::dispatch_items(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
            arg(&args, "qtyMilli")?,
            arg(&args, "date")?,
        )?),
        "warehouse_stock" => reply(crate::commands::warehouse_stock(
            app.state::<crate::commands::AppState>(),
            arg(&args, "warehouseUid")?,
        )?),
        "customer_credit" => reply(crate::commands::customer_credit(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "save_credit_doc" => reply(crate::commands::save_credit_doc(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "kind")?,
            arg(&args, "input")?,
        )?),
        "update_customer" => reply(crate::commands::update_customer(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "input")?,
        )?),
        "search_suppliers" => reply(crate::commands::search_suppliers(
            app.state::<crate::commands::AppState>(),
            arg(&args, "query")?,
        )?),
        "supplier" => reply(crate::commands::supplier(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "add_supplier" => reply(crate::commands::add_supplier(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "update_supplier" => reply(crate::commands::update_supplier(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "input")?,
        )?),
        "price_history" => reply(crate::commands::price_history(
            app.state::<crate::commands::AppState>(),
            arg(&args, "productUid")?,
        )?),
        "list_purchase_orders" => reply(crate::commands::list_purchase_orders(
            app.state::<crate::commands::AppState>(),
            arg(&args, "query")?,
        )?),
        "purchase_order" => reply(crate::commands::purchase_order(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "save_purchase_order" => reply(crate::commands::save_purchase_order(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
            arg(&args, "uid")?,
        )?),
        "issue_purchase_order" => reply(crate::commands::issue_purchase_order(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "void_purchase_order" => reply(crate::commands::void_purchase_order(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "reason")?,
        )?),
        "receive_purchase_order" => reply(crate::commands::receive_purchase_order(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "lines")?,
            arg(&args, "date")?,
        )?),
        "list_purchases" => reply(crate::commands::list_purchases(
            app.state::<crate::commands::AppState>(),
            arg(&args, "filter")?,
        )?),
        "purchase" => reply(crate::commands::purchase(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "register_purchase" => reply(crate::commands::register_purchase(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "pay_purchase" => reply(crate::commands::pay_purchase(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "amountMinor")?,
            arg(&args, "method")?,
            arg(&args, "date")?,
            arg(&args, "accountUid")?,
        )?),
        "void_purchase" => reply(crate::commands::void_purchase(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "reason")?,
        )?),
        "inventory_settings" => reply(crate::commands::inventory_settings(
            app.state::<crate::commands::AppState>(),
        )?),
        "update_inventory_settings" => reply(crate::commands::update_inventory_settings(
            app.state::<crate::commands::AppState>(),
            arg(&args, "settings")?,
        )?),
        "warehouses" => reply(crate::commands::warehouses(
            app.state::<crate::commands::AppState>(),
        )?),
        "create_warehouse" => reply(crate::commands::create_warehouse(
            app.state::<crate::commands::AppState>(),
            arg(&args, "name")?,
        )?),
        "rename_warehouse" => reply(crate::commands::rename_warehouse(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "name")?,
        )?),
        "set_default_warehouse" => reply(crate::commands::set_default_warehouse(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "archive_warehouse" => reply(crate::commands::archive_warehouse(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "adjust_stock" => reply(crate::commands::adjust_stock(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "add_stock" => reply(crate::commands::add_stock(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "transfer_stock" => reply(crate::commands::transfer_stock(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "stock_documents" => reply(crate::commands::stock_documents(
            app.state::<crate::commands::AppState>(),
        )?),
        "inventory_overview" => reply(crate::commands::inventory_overview(
            app.state::<crate::commands::AppState>(),
        )?),
        "product_inventory" => reply(crate::commands::product_inventory(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "warehouseUid")?,
        )?),
        "update_reorder_settings" => reply(crate::commands::update_reorder_settings(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "input")?,
        )?),
        "money_accounts" => reply(crate::commands::money_accounts(
            app.state::<crate::commands::AppState>(),
        )?),
        "create_money_account" => reply(crate::commands::create_money_account(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "update_money_account" => reply(crate::commands::update_money_account(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "input")?,
        )?),
        "archive_money_account" => reply(crate::commands::archive_money_account(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "account_ledger" => reply(crate::commands::account_ledger(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "transfer_money" => reply(crate::commands::transfer_money(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "move_payment" => reply(crate::commands::move_payment(
            app.state::<crate::commands::AppState>(),
            arg(&args, "payment")?,
            arg(&args, "accountUid")?,
            arg(&args, "reason")?,
        )?),
        "void_sale_payment" => reply(crate::commands::void_sale_payment(
            app.state::<crate::commands::AppState>(),
            arg(&args, "payment")?,
            arg(&args, "reason")?,
            arg(&args, "saleUid")?,
        )?),
        "channel_reclass" => reply(crate::commands::channel_reclass(
            app.state::<crate::commands::AppState>(),
            arg(&args, "apply")?,
        )?),
        "adjust_account_balance" => reply(crate::commands::adjust_account_balance(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "expense_categories" => reply(crate::commands::expense_categories(
            app.state::<crate::commands::AppState>(),
        )?),
        "add_expense_category" => reply(crate::commands::add_expense_category(
            app.state::<crate::commands::AppState>(),
            arg(&args, "name")?,
            arg(&args, "fixed")?,
        )?),
        "expense_categories_all" => reply(crate::commands::expense_categories_all(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_expense_category" => reply(crate::commands::save_expense_category(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "expense_insights" => reply(crate::commands::expense_insights(
            app.state::<crate::commands::AppState>(),
            arg(&args, "months")?,
        )?),
        "list_expenses" => reply(crate::commands::list_expenses(
            app.state::<crate::commands::AppState>(),
            arg(&args, "filter")?,
        )?),
        "expense" => reply(crate::commands::expense(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "register_expense" => reply(crate::commands::register_expense(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "pay_expense" => reply(crate::commands::pay_expense(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "amountMinor")?,
            arg(&args, "method")?,
            arg(&args, "date")?,
            arg(&args, "accountUid")?,
        )?),
        "void_expense" => reply(crate::commands::void_expense(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "reason")?,
        )?),
        "recurring" => reply(crate::commands::recurring(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_recurring" => reply(crate::commands::save_recurring(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "money_overview" => reply(crate::commands::money_overview(
            app.state::<crate::commands::AppState>(),
        )?),
        "money_calendar" => reply(crate::commands::money_calendar(
            app.state::<crate::commands::AppState>(),
            arg(&args, "days")?,
        )?),
        "dashboard" => reply(crate::commands::dashboard(
            app.state::<crate::commands::AppState>(),
        )?),
        "alerts" => reply(crate::commands::alerts(
            app.state::<crate::commands::AppState>(),
        )?),
        "import_bank_statement" => reply(crate::commands::import_bank_statement(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "bank_reconciliation" => reply(crate::commands::bank_reconciliation(
            app.state::<crate::commands::AppState>(),
            arg(&args, "accountUid")?,
        )?),
        "reconcile_bank_line" => reply(crate::commands::reconcile_bank_line(
            app.state::<crate::commands::AppState>(),
            arg(&args, "lineUid")?,
            arg(&args, "action")?,
        )?),
        "auto_reconcile_bank" => reply(crate::commands::auto_reconcile_bank(
            app.state::<crate::commands::AppState>(),
            arg(&args, "accountUid")?,
        )?),
        "delete_bank_statement" => reply(crate::commands::delete_bank_statement(
            app.state::<crate::commands::AppState>(),
            arg(&args, "statementUid")?,
        )?),
        "ledger_accounts" => reply(crate::commands::ledger_accounts(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_ledger_account" => reply(crate::commands::save_ledger_account(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "accounting_map" => reply(crate::commands::accounting_map(
            app.state::<crate::commands::AppState>(),
        )?),
        "update_accounting_map" => reply(crate::commands::update_accounting_map(
            app.state::<crate::commands::AppState>(),
            arg(&args, "map")?,
        )?),
        "journal" => reply(crate::commands::journal(
            app.state::<crate::commands::AppState>(),
            arg(&args, "from")?,
            arg(&args, "to")?,
        )?),
        "accounting_periods" => reply(crate::commands::accounting_periods(
            app.state::<crate::commands::AppState>(),
        )?),
        "close_period" => reply(crate::commands::close_period(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
        )?),
        "reopen_period" => reply(crate::commands::reopen_period(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
            arg(&args, "reason")?,
        )?),
        "add_manual_entry" => reply(crate::commands::add_manual_entry(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
        )?),
        "reverse_manual_entry" => reply(crate::commands::reverse_manual_entry(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "reason")?,
        )?),
        "alert_settings" => reply(crate::commands::alert_settings(
            app.state::<crate::commands::AppState>(),
        )?),
        "update_alert_settings" => reply(crate::commands::update_alert_settings(
            app.state::<crate::commands::AppState>(),
            arg(&args, "settings")?,
        )?),
        "product_insights" => reply(crate::commands::product_insights(
            app.state::<crate::commands::AppState>(),
            arg(&args, "windowDays")?,
        )?),
        "product_trend" => reply(crate::commands::product_trend(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "customer_insights" => reply(crate::commands::customer_insights(
            app.state::<crate::commands::AppState>(),
        )?),
        "incoterms" => reply(crate::commands::incoterms(
            app.state::<crate::commands::AppState>(),
        )?),
        "list_imports" => reply(crate::commands::list_imports(
            app.state::<crate::commands::AppState>(),
            arg(&args, "view")?,
            arg(&args, "query")?,
        )?),
        "import" => reply(crate::commands::import(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "save_import" => reply(crate::commands::save_import(
            app.state::<crate::commands::AppState>(),
            arg(&args, "input")?,
            arg(&args, "uid")?,
        )?),
        "set_import_stage" => reply(crate::commands::set_import_stage(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "stage")?,
            arg(&args, "note")?,
        )?),
        "change_import_eta" => reply(crate::commands::change_import_eta(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "eta")?,
            arg(&args, "reason")?,
        )?),
        "add_import_cost" => reply(crate::commands::add_import_cost(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "input")?,
        )?),
        "update_import_cost" => reply(crate::commands::update_import_cost(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "costId")?,
            arg(&args, "input")?,
        )?),
        "remove_import_cost" => reply(crate::commands::remove_import_cost(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "costId")?,
            arg(&args, "reason")?,
        )?),
        "pay_import_cost" => reply(crate::commands::pay_import_cost(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "costId")?,
            arg(&args, "amountMinor")?,
            arg(&args, "method")?,
            arg(&args, "date")?,
            arg(&args, "accountUid")?,
        )?),
        "receive_import" => reply(crate::commands::receive_import(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "lines")?,
            arg(&args, "date")?,
        )?),
        "close_import" => reply(crate::commands::close_import(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
        )?),
        "void_import" => reply(crate::commands::void_import(
            app.state::<crate::commands::AppState>(),
            arg(&args, "uid")?,
            arg(&args, "reason")?,
        )?),
        "set_business_logo" => reply(crate::commands::set_business_logo(
            app.state::<crate::commands::AppState>(),
            arg(&args, "logo")?,
        )?),
        "tax_profile" => reply(crate::commands::tax_profile(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_tax_profile" => reply(crate::commands::save_tax_profile(
            app.state::<crate::commands::AppState>(),
            arg(&args, "profile")?,
        )?),
        "f29" => reply(crate::commands::f29(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
        )?),
        "save_f29_inputs" => reply(crate::commands::save_f29_inputs(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
            arg(&args, "inputs")?,
        )?),
        "import_rcv" => reply(crate::commands::import_rcv(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
            arg(&args, "direction")?,
            arg(&args, "fileName")?,
            arg(&args, "text")?,
        )?),
        "clear_rcv" => reply(crate::commands::clear_rcv(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
            arg(&args, "direction")?,
        )?),
        "add_tax_document" => reply(crate::commands::add_tax_document(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
            arg(&args, "input")?,
        )?),
        "delete_tax_document" => reply(crate::commands::delete_tax_document(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
        )?),
        "set_tax_document_kind" => reply(crate::commands::set_tax_document_kind(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
            arg(&args, "kind")?,
        )?),
        "mark_f29_declared" => reply(crate::commands::mark_f29_declared(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
            arg(&args, "declared77")?,
            arg(&args, "declared91")?,
            arg(&args, "folio")?,
        )?),
        "reopen_f29" => reply(crate::commands::reopen_f29(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
            arg(&args, "reason")?,
        )?),
        "workers" => reply(crate::commands::workers(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_worker" => reply(crate::commands::save_worker(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
            arg(&args, "input")?,
        )?),
        "payroll_indicators" => reply(crate::commands::payroll_indicators(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
        )?),
        "save_payroll_indicators" => reply(crate::commands::save_payroll_indicators(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
            arg(&args, "indicators")?,
            arg(&args, "source")?,
        )?),
        "payroll" => reply(crate::commands::payroll(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
        )?),
        "payslip" => reply(crate::commands::payslip(
            app.state::<crate::commands::AppState>(),
            arg(&args, "workerId")?,
            arg(&args, "period")?,
        )?),
        "payslip_by_id" => reply(crate::commands::payslip_by_id(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
        )?),
        "save_payslip" => reply(crate::commands::save_payslip(
            app.state::<crate::commands::AppState>(),
            arg(&args, "workerId")?,
            arg(&args, "period")?,
            arg(&args, "month")?,
        )?),
        "emit_payslip" => reply(crate::commands::emit_payslip(
            app.state::<crate::commands::AppState>(),
            arg(&args, "workerId")?,
            arg(&args, "period")?,
            arg(&args, "payDate")?,
        )?),
        "void_payslip" => reply(crate::commands::void_payslip(
            app.state::<crate::commands::AppState>(),
            arg(&args, "id")?,
            arg(&args, "reason")?,
        )?),
        "discard_payslip" => reply(crate::commands::discard_payslip(
            app.state::<crate::commands::AppState>(),
            arg(&args, "workerId")?,
            arg(&args, "period")?,
        )?),
        "payroll_settings" => reply(crate::commands::payroll_settings(
            app.state::<crate::commands::AppState>(),
        )?),
        "save_payroll_settings" => reply(crate::commands::save_payroll_settings(
            app.state::<crate::commands::AppState>(),
            arg(&args, "settings")?,
        )?),
        "previred" => reply(crate::commands::previred(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
        )?),
        "lre" => reply(crate::commands::lre(
            app.state::<crate::commands::AppState>(),
            arg(&args, "period")?,
        )?),
        "severance" => reply(crate::commands::severance(
            app.state::<crate::commands::AppState>(),
            arg(&args, "workerId")?,
            arg(&args, "form")?,
        )?),
        "f22" => reply(crate::commands::f22(
            app.state::<crate::commands::AppState>(),
            arg(&args, "year")?,
        )?),
        "save_f22_inputs" => reply(crate::commands::save_f22_inputs(
            app.state::<crate::commands::AppState>(),
            arg(&args, "year")?,
            arg(&args, "inputs")?,
        )?),
        _ => Err(crate::commands::CommandError::validation(format!(
            "operación desconocida: {cmd}"
        ))),
    }
}
