import {z} from "zod";
// Closed phrases only. An arbitrary prose field could carry a credential,
// contact address, spending detail or instructions from source material.
export const preference = z
  .object({
    nota: z.enum([
      "Títulos breves",
      "Títulos descriptivos",
      "Short titles",
      "Descriptive titles",
      "Conclusiones primero",
      "Conclusions first",
      "Usar entrega en lugar de envío",
      "Prefer delivery over shipping",
      "Separar demora de cancelación",
      "Separate delays from cancellations",
    ]),
  })
  .strict();
