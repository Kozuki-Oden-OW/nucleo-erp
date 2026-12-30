// Proveedores del modelo del asistente para la demostración (en NÚCLEO instalado la lista llega
// del programa: `assistant_ops::providers`). Mismos datos, para que la pantalla se vea igual.
import type { AssistantProvider } from "../data";

export const DEMO_PROVIDERS: AssistantProvider[] = [
  {
    id: "anthropic", name: "Anthropic", console: "platform.claude.com", key_example: "sk-ant-…",
    model_fast: "claude-haiku-5-5", model_smart: "claude-sonnet-5-6",
    prices: [
      { model: "claude-haiku-5-5", input: 100, output: 500, cache_write: 125, cache_read: 10 },
      { model: "claude-sonnet-5-5", input: 2000, output: 10000, cache_write: 2500, cache_read: 100 },
      { model: "claude-sonnet-5-6", input: 2000, output: 10000, cache_write: 2500, cache_read: 100 },
      { model: "claude-opus-5-6", input: 4000, output: 20000, cache_write: 5000, cache_read: 200 },
    ],
    can_think: false,
    data_note: "Lo que el asistente lee de tu negocio para responder viaja a los servidores de Anthropic y queda sujeto a su política de privacidad. Tus datos siguen guardados solo en este computador.",
    price_note: "",
  },
  {
    id: "deepseek", name: "DeepSeek", console: "platform.deepseek.com", key_example: "sk-…",
    model_fast: "deepseek-flash", model_smart: "deepseek-flash",
    prices: [{ model: "deepseek-flash", input: 150, output: 600, cache_write: 150, cache_read: 3 }],
    can_think: true,
    data_note: "Lo que el asistente lee de tu negocio para responder (clientes, ventas, correos) viaja a los servidores de DeepSeek, una empresa con sede en China, y queda sujeto a su política de privacidad. Tus datos siguen guardados solo en este computador.",
    price_note: "DeepSeek cobra el doble en su horario punta (de 01:00 a 04:00 y de 06:00 a 10:00 UTC, de lunes a viernes: en Chile, la noche y la madrugada). Los valores de partida son los del resto del día.",
  },
  {
    id: "kimi", name: "Kimi", console: "platform.kimi.ai", key_example: "sk-…",
    model_fast: "kimi-k3.2-flash", model_smart: "kimi-k3.2-flash",
    prices: [{ model: "kimi-k3.2-flash", input: 300, output: 1200, cache_write: 300, cache_read: 6 }],
    can_think: false,
    data_note: "Lo que el asistente lee de tu negocio para responder (clientes, ventas, correos) viaja a los servidores de Moonshot AI, una empresa con sede en Beijing, China, y queda sujeto a su política de privacidad. Tus datos siguen guardados solo en este computador.",
    price_note: "Kimi K3.2 Flash siempre piensa antes de responder (lo pensado se cobra como salida): NÚCLEO le pide poco esfuerzo en lo rutinario y más en lo que pide criterio. Su caché es automática.",
  },
];
