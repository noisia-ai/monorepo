# Preparar la promoción del 23 de diciembre de 2026

El objetivo es que el auditor pueda ensayar el 22 y el fundador operar con [una página el día del corte](../80b_DIA_D_23_DIC.md). Este trabajo se verifica en local y en CI con datos sintéticos. El auditor ejecuta las operaciones de ambiente del [procedimiento de promoción](../80_PRODUCTION_RESET_RUNBOOK.md#promover-uat).

## Progreso

1. Limpieza por área en #673–#676. El [mapa](../78_LIVE_CODE_MAP_2026-12.md) del #677 distingue las 260 entradas HTTP del corte de las 229 que quedarían. Se mantienen todas las páginas de producto.
2. #678 cubre las aperturas de documento, los adjuntos, el acceso y la recuperación de errores. Se probaron 267 navegaciones y doce combinaciones de pantalla, navegador y tamaño.
3. #679 ensaya la última migración de cada revisión, compara las variables por nombre y exige una salida vacía del verificador de privilegios de PG17.
4. #680 comprueba las dependencias. #681 verifica entregas firmadas de eventos de sesión. El interruptor adicional está apagado de inicio.
5. #682 inventaría el respaldo sin modificarlo. Comparar las revisiones de cada PR con sus controles de GitHub antes de integrar. El estado de las revisiones cambia y se registra en la entrega local del auditor.

## Sorpresas y descubrimientos

- El worker ya publica una señal cada 15 segundos y su vigencia es de 45 segundos. La comprobación de arranque de Railway y el contenedor aislado sólo requieren que Studio responda. El monitor externo debe consultar `/api/health?deep=1` y alertar ante 503, demora o `readiness` distinta de `ok`. Si Redis falla, la vigencia del worker queda indeterminada. Verificar también acumulación de trabajos.
- El árbol de `develop` en `7fc2ad210` acaba en 0343. La 0344 viaja en #672. Una simulación con el último archivo no prueba el estado de la base.
- Los retiros de corpus y preparación de tópicos modifican la misma línea de scripts de prueba. Al integrar, conservar ambas listas de retiros. Si se integra #664 primero, conservar en #675 el retiro de los controles obsoletos y las pruebas de permisos del resto de la interfaz.

## Registro de decisiones

- Mantener un solo entorno de producto. Ni el sitio, ni su fuente, ni `main` participan en el corte. Conservar ambos destinos de identidad durante la transición. Un único grupo de consumidores por cola.
- Antes de la promoción, anotar en privado para **cada** pareja de Railway los identificadores de los despliegues activos de Studio y worker, sus SHA, la revisión de variables, proyecto, origen, TTL, destino DNS, correo, emisor y retornos. Guardar referencias al gestor de secretos. Evitar elegir por fecha o por el último despliegue de la lista.
- Las funciones de agente no se activan con el cambio de dominio. El auditor registra después `/api/agents/webhook` para `session.status_idled` y `session.status_terminated`. Configura `ANTHROPIC_WEBHOOK_SIGNING_KEY` y habilita `NOISIA_AGENT_WEBHOOK_ENABLED` únicamente con `NOISIA_AGENT_ENABLED` en el servicio previsto. El [contrato de Managed Agents](https://platform.claude.com/docs/en/managed-agents/webhooks) exige verificar el cuerpo sin transformar y deduplicar por evento. El receptor acusa los tipos no utilizados sin guardar contenido.

## Ensayo y comprobación del auditor

1. Seleccionar el SHA de integración con `verify` y `migrated-schema` verdes. Ejecutar `node scripts/release/plan.mjs --develop --through latest` y `node scripts/release/smoke.mjs` sin credenciales. Comparar `node scripts/release/variables.mjs` con la configuración privada de cada servicio. Revisar los seis pares de identidad y versión de los agentes sin encender funciones. Comprobar `RESEND_FROM_EMAIL` y `RESEND_API_KEY` en Studio.
2. Antes de abrir escrituras, contrastar el registro SQL real y el plan con `--through` numérico. Verificar el catálogo con `scripts/release/verify-public-schema.sql` en modo lectura. Confirmar respaldo recuperable y copia de objetos separada. Seguir `scripts/release/BACKUP.md` para el inventario de cada pareja compatible. La instalación histórica puede tener un esquema anterior. En ese caso conservar su respaldo nativo y su inventario propio.
3. Con el receptor de prueba aislado y el destino HTTPS configurado, el auditor puede ejecutar esta prueba desde `services/workers`. Avisar a quien atiende incidentes. El envío ocurre sólo en el ensayo del auditor.

```sh
node --import tsx --input-type=module -e '
import { fatalAlertV1 } from "./src/process-errors.ts"
const send = fatalAlertV1(process.env.NOISIA_WORKER_FATAL_WEBHOOK_URL)
if (!send) process.exit(1)
try { await send("rejection") } catch { process.exit(1) }
'
```

Verificar en el receptor un único evento de workers de severidad fatal y tipo rejection, sin traza ni datos de negocio. Cerrar el incidente sintético. La salida del comando por sí sola no comprueba la recepción.

4. Para el humo real del auditor usar `node scripts/release/smoke.mjs --execute --target promote-uat` con las variables privadas indicadas en el documento 80 y una marca sintética ya completa. Comprobar también un enlace directo con sesión vencida y una invitación desde una ventana limpia. La cuenta cliente debe ver sólo su organización. Comprobar que no haya un segundo consumidor, errores recurrentes ni nuevos cobros.

## Resultado y retrospectiva

El ensayo separa las comprobaciones automatizadas de las decisiones operativas. Si hay fallas de acceso, desvío de datos o gasto inesperado, retirar admisión. Para regresar sólo de versión, usar los dos identificadores guardados como **UAT anterior** si aún son compatibles con el esquema. Restaurar sus revisiones de configuración manteniendo el dominio elegido. Para deshacer el corte, parar el grupo promovido antes de reactivar la pareja **producción anterior**. Restituir sus referencias originales de Postgres, Storage, Redis, colas, identidad, correo, alertas y límites. Restaurar `KINDE_SITE_URL`, `KINDE_POST_LOGIN_REDIRECT_URL`, `KINDE_POST_LOGOUT_REDIRECT_URL`, `KINDE_POST_LOGIN_ALLOWED_URL_REGEX` y `NEXT_PUBLIC_APP_URL`. Reconstruir si cambian variables públicas. Comprobar TLS, DNS, login y salida, humo y la versión del sitio. No reproducir cobros ni revertir migraciones en sitio. Registrar hora, cambios posteriores al respaldo, trabajos conciliados y resultado del regreso.
