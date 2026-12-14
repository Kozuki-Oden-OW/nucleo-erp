-- Envíos: cuándo se dejó el paquete en el punto del courier (por ejemplo un Punto Blue Express). Con
-- esta fecha la pantalla de Envíos distingue «envío creado» (ya tiene N° de seguimiento) de «en el
-- punto» (ya se entregó al courier, que todavía no lo marca en camino). El estado guardado no cambia.
ALTER TABLE shipments ADD COLUMN dropped_on TEXT CHECK (dropped_on IS NULL OR date(dropped_on) IS dropped_on);
