import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  Coins,
  MagnifyingGlass,
  Star,
  Clock,
  Truck,
  Heart,
  Users,
  TrendUp,
  ChatCircle,
  MapPin,
  ShoppingBag,
  ShieldCheck,
  Globe,
  Package,
  Warning,
  Lightbulb,
  Storefront,
  ChartBar,
  Question,
} from "@phosphor-icons/react/ssr";
import { SignalSourceIcon } from "../../components/ui/SignalSourceIcon";

const terms = [
  [Coins, "precio costo ahorro dinero price cost savings money"],
  [MagnifyingGlass, "busqueda buscar search research investigar"],
  [Star, "resena resenas review reviews calificacion rating"],
  [Clock, "espera tiempo wait time speed rapidez"],
  [Truck, "delivery entrega envio shipping"],
  [Heart, "amor preferencia love favorito favorite"],
  [Users, "personas gente people audiencia audience"],
  [TrendUp, "crecimiento tendencia trend growth"],
  [ChatCircle, "conversacion comentario comentarios conversation comments"],
  [MapPin, "region ubicacion pais location country"],
  [ShoppingBag, "compra purchase shopping"],
  [ShieldCheck, "confianza seguridad trust safety"],
  [Globe, "internet global mundo world"],
  [Package, "producto empaque product packaging"],
  [Warning, "alerta problema risk riesgo warning"],
  [Lightbulb, "idea oportunidad opportunity"],
  [Storefront, "tienda store retail"],
  [ChartBar, "datos data grafica chart"],
] as const;
const normalize = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
export function icon(term: string, color: string) {
  const word = normalize(term);
  const network =
    /^(x|twitter|instagram|facebook|youtube|reddit|tiktok|telegram|whatsapp|pinterest|bluesky|google|web|rss)$/u.test(
      word,
    );
  const entry = terms.find(([, words]) => words.split(" ").includes(word));
  const svg = network
    ? renderToStaticMarkup(createElement(SignalSourceIcon, { platform: word, size: 16 }))
    : renderToStaticMarkup(createElement(entry?.[0] ?? Question, { size: 16, color }));
  return {
    family: network ? "SignalSourceIcon" : "Phosphor",
    meaning: network ? word : (entry?.[1].split(" ")[0] ?? "unknown"),
    svg: svg.slice(svg.indexOf("<svg"), svg.lastIndexOf("</svg>") + 6).replaceAll("currentColor", color),
  };
}
