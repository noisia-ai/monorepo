# Diferencias de configuración · 23 de diciembre

Corte `b89ba089d`, con 370 migraciones numeradas hasta 0408. Desde la raíz, `node scripts/release/variables.mjs` compara los nombres en el código con el apartado 7 de [80](80_PRODUCTION_RESET_RUNBOOK.md). El listado inferior reproduce ese resultado. No se consultaron ambientes. Repetir la comparación en el SHA elegido y contrastar en privado con cada servicio.

## Comprobaciones del auditor

1. Verificar primero el esquema. Actualizar workers antes que Studio y comprobar que el consumidor usa la misma base, Redis y espacio de colas. Revisar `NOISIA_CONNECTORS_ENABLED`, `NOISIA_CONNECTOR_TRAFFIC_ENABLED` y `NOISIA_CONNECTOR_QUEUE_NAMESPACE`. Sólo en workers, cotejar `MONID_API_KEY` y `SENTIONE_FREE_API_KEY` con el proveedor de cada cuenta activa.
2. La ingesta diaria se autoriza en la base por workspace. `NOISIA_AUTOMATIC_PROCESSING_ENABLED` controla el procesamiento inicial. Revisar ambos por separado. Excluir `CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT` y `NOISIA_MFP_PG_CI` del despliegue.
3. En Studio verificar por separado identidad y versión de los siete perfiles enumerados en 80. Revisar `NOISIA_AGENT_ESTUDIO_LEGACY_VERSION` antes de reanudar estudios y `ANTHROPIC_WEBHOOK_SIGNING_KEY` si se activa `NOISIA_AGENT_WEBHOOK_ENABLED`. Retirar `NOISIA_BOOTSTRAP_FOUNDER_EMAILS` tras el alta.
4. `KINDE_POST_LOGIN_ALLOWED_URL_REGEX` es opcional para el arranque. Si se configura, validar el patrón y probar los retornos de inicio de sesión e invitación. Conservar `PORT` para el proceso. La autorización procede de la base.

El análisis estático incluye constantes y módulos inactivos. Puede omitir nombres dinámicos o leídos por SDK. Las bibliotecas toman sus variables de los procesos que las cargan. No activar opciones de ensayo ni de gasto para eliminar diferencias de esta lista.

## Studio

**Leídas o referenciadas y ausentes de la tabla**

- `ELEVENLABS_API_KEY`
- `NOISIA_AGENT_POSITION_TOPICS`
- `NOISIA_BOOTSTRAP_FOUNDER_EMAILS`
- `NOISIA_CLIP_MICRO_USD_PER_CHARACTER`
- `NOISIA_CLIP_PROFESSIONAL_VOICE_ID`
- `NOISIA_CLIP_VOICE_CAP_MICRO_USD`
- `NOISIA_CONVERSATIONAL_ONBOARDING`
- `NOISIA_STUDIO_DB_POOL_MAX`
- `NOISIA_STUDY_AGENT_CAP_MICRO_USD`
- `NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK`
- `NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK`
- `NOISIA_STUDY_CAP_MICRO_USD`
- `NOISIA_STUDY_DRILL_HMAC_KEY`
- `NOISIA_STUDY_EVAL_ACTOR_ID`
- `NOISIA_STUDY_EVAL_UAT_HOST`
- `NOISIA_STUDY_EVAL_WORKSPACE_ID`
- `NOISIA_STUDY_GALLERY_RENDER`
- `NOISIA_STUDY_IMAGE_CAP_MICRO_USD`
- `NOISIA_STUDY_IMAGE_MICRO_USD`
- `NOISIA_STUDY_MAX_PERIOD_YEARS`
- `NOISIA_STUDY_REVIEWER_CAP_MICRO_USD`
- `NOISIA_STUDY_REVIEWER_ENABLED`
- `NOISIA_STUDY_SANDBOX_DATA`
- `NOISIA_STUDY_STYLE_AGENT_CAP_MICRO_USD`
- `NOISIA_STUDY_XL_CAP_MICRO_USD`
- `NOISIA_STUDY_XL_INPUT_USD_PER_MTOK`
- `NOISIA_STUDY_XL_MODEL`
- `NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK`
- `OPENAI_API_KEY`
- `PATH`
- `STUDY_IMAGE_MODEL`

**En la tabla sin referencia directa detectada**

- `ANTHROPIC_MODEL_BRAND_OS`
- `ANTHROPIC_MODEL_STUDY_INTAKE`
- `ANTHROPIC_STUDY_INTAKE_MAX_TOKENS`
- `ANTHROPIC_STUDY_INTAKE_TIMEOUT_MS`
- `ANTHROPIC_STUDY_INTAKE_WEB_SEARCH_MAX_USES`
- `KINDE_POST_LOGIN_ALLOWED_URL_REGEX`
- `NOISIA_INTERNAL_EMAIL_DOMAINS`
- `NOISIA_KNOWLEDGE_UPLOAD_DIR`
- `PORT`

## Worker

**Leídas o referenciadas y ausentes de la tabla**

- `NOISIA_MFP_PG_CI`
- `NOISIA_WORKSPACE_ENGINE_MEMORY_BUDGET_BYTES`
- `POSTHOG_HOST`
- `POSTHOG_KEY`

**En la tabla sin referencia directa detectada**

Ninguna.

## Biblioteca db

**Leídas o referenciadas y ausentes de la tabla**

- `CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT`
- `NODE_ENV`
- `NOISIA_WORKSPACE_INTERPRETATION_ENABLED`
- `NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED`
- `RAILWAY_ENVIRONMENT_NAME`

**En la tabla sin referencia directa detectada**

Ninguna.

## Motor

**Leídas o referenciadas y ausentes de la tabla**

- `ANTHROPIC_API_KEY`
- `NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK`
- `NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK`

**En la tabla sin referencia directa detectada**

Ninguna.
