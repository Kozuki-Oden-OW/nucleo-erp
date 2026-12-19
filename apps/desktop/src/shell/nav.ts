// Árbol de navegación (Blueprint §4.2) y visibilidad por perfil (§1.3).
import { BadgePercent, Banknote, BarChart3, Boxes, Building2, ClipboardList, FileText, HandCoins, Home, Landmark, Package, Receipt, Settings, Ship, Sparkles, ShoppingBag, ShoppingCart, Truck, Users, type LucideIcon, Bot } from "lucide-react";
import type { Feature } from "../data/backend";
import type { BusinessProfile } from "../data/types";

export interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  href: string;
  /** Perfiles que lo muestran por defecto. */
  profiles: BusinessProfile[];
  /** Funcionalidad del backend que lo habilita; sin ella aparece "próximamente". */
  feature?: Feature;
  /** Fase del roadmap en que llega al escritorio. */
  phase: number;
  /** Permiso para verlo; sin él, el módulo no aparece en el menú. */
  perm?: string;
  children?: { label: string; href: string }[];
}

const ALL: BusinessProfile[] = ["emprendedor", "negocio", "empresa"];

export const NAV: NavItem[] = [
  { id: "inicio", label: "Inicio", icon: Home, href: "/inicio", profiles: ALL, feature: "dashboard", phase: 12 },
  { id: "asistente", label: "Asistente", icon: Sparkles, href: "/asistente", profiles: ALL, phase: 12 },
  { id: "agentes", label: "Agentes", icon: Bot, href: "/agentes", profiles: ALL, phase: 12, perm: "ventas.ver" },
  {
    id: "vender", label: "Vender", icon: ShoppingBag, href: "/ventas", profiles: ALL, feature: "ventas", phase: 5, perm: "ventas.ver",
    children: [
      { label: "Ventas", href: "/ventas" },
      { label: "Cotizaciones", href: "/ventas?tab=cotizaciones" },
      { label: "Pendientes de documentación", href: "/ventas?tab=pendientes_doc" },
    ],
  },
  { id: "pedidos", label: "Mesa de pedidos", icon: ClipboardList, href: "/pedidos", profiles: ALL, feature: "ventas", phase: 12, perm: "ventas.ver" },
  { id: "clientes", label: "Clientes", icon: Users, href: "/clientes", profiles: ALL, feature: "clientes", phase: 1, perm: "clientes.ver" },
  { id: "productos", label: "Productos y servicios", icon: Package, href: "/productos", profiles: ALL, feature: "productos", phase: 5, perm: "productos.ver" },
  { id: "promociones", label: "Descuentos y promociones", icon: BadgePercent, href: "/promociones", profiles: ALL, feature: "promociones", phase: 12, perm: "productos.ver" },
  { id: "comprar", label: "Comprar", icon: ShoppingCart, href: "/compras", profiles: ["negocio", "empresa"], feature: "compras", phase: 6, perm: "compras.ver" },
  { id: "inventario", label: "Inventario", icon: Boxes, href: "/inventario", profiles: ALL, feature: "inventario", phase: 7, perm: "inventario.ver" },
  { id: "envios", label: "Envíos", icon: Truck, href: "/envios", profiles: ALL, feature: "envios", phase: 12, perm: "ventas.ver" },
  { id: "gastos", label: "Gastos", icon: Receipt, href: "/gastos", profiles: ALL, feature: "gastos", phase: 12, perm: "dinero.ver" },
  { id: "dinero", label: "Dinero", icon: Banknote, href: "/dinero", profiles: ALL, feature: "dinero", phase: 8, perm: "dinero.ver" },
  { id: "comex", label: "COMEX", icon: Ship, href: "/comex", profiles: ["empresa"], feature: "comex", phase: 9, perm: "comex.ver" },
  { id: "contabilidad", label: "Impuestos", icon: Landmark, href: "/contabilidad", profiles: ["negocio", "empresa"], feature: "impuestos", phase: 10, perm: "contabilidad.ver" },
  { id: "remuneraciones", label: "Remuneraciones", icon: HandCoins, href: "/remuneraciones", profiles: ["negocio", "empresa"], feature: "remuneraciones", phase: 10, perm: "remuneraciones.ver" },
  { id: "analisis", label: "Análisis y reportes", icon: BarChart3, href: "/analisis", profiles: ["negocio", "empresa"], feature: "reportes", phase: 12, perm: "reportes.ver" },
  { id: "documentos", label: "Documentos", icon: FileText, href: "/documentos", profiles: ALL, feature: "documentos", phase: 4, perm: "documentos.ver" },
];

export const NAV_FOOTER: NavItem[] = [
  { id: "negocio", label: "Mi negocio", icon: Building2, href: "/config/negocio", profiles: ALL, feature: "negocio", phase: 4, perm: "config.ver" },
  { id: "config", label: "Configuración", icon: Settings, href: "/config/respaldos", profiles: ALL, phase: 1 },
];

/** Módulos visibles para el perfil, más los que la persona decidió mostrar. */
export function visibleNav(profile: BusinessProfile, extra: string[], can: (p: string) => boolean): NavItem[] {
  return NAV.filter((n) => (n.profiles.includes(profile) || extra.includes(n.id)) && (!n.perm || can(n.perm)));
}

export function hiddenNav(profile: BusinessProfile, extra: string[], can: (p: string) => boolean): NavItem[] {
  return NAV.filter((n) => !n.profiles.includes(profile) && !extra.includes(n.id) && (!n.perm || can(n.perm)));
}
