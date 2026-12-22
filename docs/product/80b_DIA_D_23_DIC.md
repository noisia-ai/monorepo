# Studio · miércoles 23 de diciembre

**Hora de Ciudad de México.** Horarios estimados. Se promueven `studio-uat` y `workers-uat` con sus datos y colas. La web pública y `main` quedan intactas.

## Antes del miércoles

- **Fundador, DNS.** Bajar el TTL del registro de Studio con al menos el TTL anterior de antelación al corte. Guardar destino y TTL originales. Verificar la propagación y restaurar el TTL al estabilizar el dominio o volver atrás.
- **Auditor.** Registrar en privado las referencias del sitio público. Ejecutar `node scripts/release/site.mjs origin/main origin/main` como control y `node scripts/release/site.mjs "$SITE_BEFORE" "$SITE_AFTER"` con las revisiones efectivas antes y después del cambio. Exigir `preserved=true` y verificar las rutas directamente. Si difieren, mantener la versión pública anterior.

## Martes 22 · ensayo

**10:00 · Auditor.** Ensayar el [plan y el regreso](PROMPT_LOOPING/PLAN_LISTO_PARA_PRODUCCION_23_DIC.md). Guardar dos pares de despliegues de Railway con sus variables, **UAT anterior** y **producción anterior**. Comprobar CI, respaldo restaurable y cero hallazgos de permisos.

**11:00 · Fundador.** Desconectar despliegues automáticos de ambas parejas. En Kinde añadir el retorno `https://studio.noisia.ai/api/auth/kinde_callback` y la salida `https://studio.noisia.ai`. Conservar los retornos actuales. Verificar remitente de Resend y respaldo de archivos.

**11:30 · Auditor.** Enviar el [incidente sintético](PROMPT_LOOPING/PLAN_LISTO_PARA_PRODUCCION_23_DIC.md#ensayo-y-comprobación-del-auditor) con `fatalAlertV1` al receptor de `NOISIA_WORKER_FATAL_WEBHOOK_URL`. Verificar recepción y cierre sin detener el worker.

## Miércoles 23 · apertura

**08:00 · Auditor.** Cerrar escrituras y gasto, dejar terminar los trabajos activos, guardar los últimos recibos y ejecutar el [inventario de respaldo](../../scripts/release/BACKUP.md) con las escrituras detenidas. Cotejar la restauración con las tablas, objetos, marcas y referencias del corte. Verificar migraciones sin huecos.

**09:00 · Fundador.** En Railway ajustar `KINDE_SITE_URL`, retornos, `NEXT_PUBLIC_APP_URL` y `KINDE_POST_LOGIN_ALLOWED_URL_REGEX` según [Promover UAT](80_PRODUCTION_RESET_RUNBOOK.md#promover-uat). Comprobar Resend. Mover sólo `studio.noisia.ai` y su registro DNS.

**09:10 · Auditor.** Verificar que sólo haya un grupo de consumidores de Redis por cola. Detener el anterior antes de activar el nuevo y comprobar pendientes y latidos. Desplegar worker y luego Studio reconstruido. Verificar certificado, `/api/health?deep=1`, inicio y cierre de sesión. Ejecutar el humo de lectura hasta el estudio terminado.

**09:30 · Auditor.** Abrir primero a una cuenta interna. Invitar a una de cliente y comprobar correo, acceso a su marca y rechazo de otra. Verificar web y colas antes de abrir al resto.

**10:00 · Fundador.** Pausar los servicios anteriores y su base si la web no depende de ella. Conservarla 14 días sin borrar nada.

## Si algo falla

1. **Auditor.** Cerrar escrituras, parar consumidores, comprobar que no se solapen al reactivar la pareja previa y conservar cambios y recibos.
2. **Auditor, si falla el código.** Restaurar la pareja **UAT anterior** compatible, con sus variables y el dominio vigente. Reconstruir Studio.
3. **Dominio o datos.** El fundador reactiva base y Redis anteriores. El auditor recupera **producción anterior** y sus [variables originales](PROMPT_LOOPING/PLAN_LISTO_PARA_PRODUCCION_23_DIC.md#resultado-y-retrospectiva) de datos, colas, Kinde, correo y dominio. El fundador repone DNS, dominio y retornos. El auditor invalida sesiones.
4. **Auditor.** Repetir el humo. Mantener sólo lectura hasta conciliar escrituras y cobros.
