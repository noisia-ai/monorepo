# Diferencias de configuración · 18 de diciembre

Desde la raíz, `node scripts/release/variables.mjs` compara el código en Git con la tabla del apartado 7 de [80](80_PRODUCTION_RESET_RUNBOOK.md). Sólo imprime nombres. No lee el entorno del operador ni archivos de credenciales. El corte es `7fc2ad210`. Volver a generarlo tras integrar los cambios. El webhook de agentes añadirá `NOISIA_AGENT_WEBHOOK_ENABLED` en Studio, apagado de inicio.

La búsqueda abarca referencias de ejecución, constantes y los seis perfiles de agentes. Excluye scripts, pruebas, migraciones y seeds. Puede incluir módulos inactivos y omitir nombres construidos dinámicamente o usados por paquetes externos. Que falte un nombre en la tabla no implica que deba activarse. Falta contrastar cada fila con Railway en privado. Las bibliotecas se configuran en los procesos que las cargan.

- Conservar `KINDE_POST_LOGIN_ALLOWED_URL_REGEX` para el SDK y `PORT` para el proceso. Revisar la retirada de `NOISIA_INTERNAL_EMAIL_DOMAINS`. El acceso depende de la base.
- Retirar `NOISIA_BOOTSTRAP_FOUNDER_EMAILS` tras el alta. Excluir `CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT`. Los interruptores de gasto y de conectores se revisan con sus límites y recibos antes de abrir tráfico.
- Mantener alineados el perfil de ejecución, la identidad de la base y Redis, y los nombres de cola en ambos servicios. Cambiar el dominio no exige cambiar las conexiones.

## Studio

**Leídas o referenciadas y ausentes de la tabla**

- `ANTHROPIC_WEBHOOK_SIGNING_KEY`
- `NOISIA_AGENT_ALTA_ID`
- `NOISIA_AGENT_ALTA_VERSION`
- `NOISIA_AGENT_ANALISTA_ID`
- `NOISIA_AGENT_ANALISTA_VERSION`
- `NOISIA_AGENT_BRIEF_ENABLED`
- `NOISIA_AGENT_BUDGET_CENTS`
- `NOISIA_AGENT_CLIENTE_ID`
- `NOISIA_AGENT_CLIENTE_VERSION`
- `NOISIA_AGENT_ENABLED`
- `NOISIA_AGENT_ENVIRONMENT_ID`
- `NOISIA_AGENT_ESTUDIO_ID`
- `NOISIA_AGENT_ESTUDIO_VERSION`
- `NOISIA_AGENT_FUENTES_ID`
- `NOISIA_AGENT_FUENTES_VERSION`
- `NOISIA_AGENT_INSIGHTS_ENABLED`
- `NOISIA_AGENT_POSITION_TOPICS`
- `NOISIA_AGENT_REDACTOR_ID`
- `NOISIA_AGENT_REDACTOR_VERSION`
- `NOISIA_AGENT_SOURCES_ENABLED`
- `NOISIA_AGENT_STUDIES_ENABLED`
- `NOISIA_AGENT_TOOLS_ENABLED`
- `NOISIA_BOOTSTRAP_FOUNDER_EMAILS`
- `NOISIA_CONNECTORS_ENABLED`
- `NOISIA_CONNECTOR_TRAFFIC_ENABLED`
- `NOISIA_CONVERSATIONAL_ONBOARDING`
- `NOISIA_STUDIO_DB_POOL_MAX`
- `NOISIA_STUDY_CAP_MICRO_USD`
- `NOISIA_STUDY_XL_CAP_MICRO_USD`
- `NOISIA_STUDY_XL_INPUT_USD_PER_MTOK`
- `NOISIA_STUDY_XL_MODEL`
- `NOISIA_STUDY_XL_OUTPUT_USD_PER_MTOK`

**En la tabla sin referencia directa detectada**

- `KINDE_POST_LOGIN_ALLOWED_URL_REGEX`
- `NOISIA_INTERNAL_EMAIL_DOMAINS`
- `PORT`

## Worker

**Leídas o referenciadas y ausentes de la tabla**

- `NOISIA_CONNECTORS_ENABLED`
- `NOISIA_CONNECTOR_QUEUE_NAMESPACE`
- `NOISIA_CONNECTOR_TRAFFIC_ENABLED`
- `POSTHOG_HOST`
- `POSTHOG_KEY`
- `SENTIONE_FREE_API_KEY`

**En la tabla sin referencia directa detectada**

Ninguna.

## Biblioteca db

**Leídas o referenciadas y ausentes de la tabla**

- `CONNECTOR_TEST_MAX_MENTIONS_PER_SLOT`
- `NODE_ENV`
- `NOISIA_AGENT_TOOLS_ENABLED`
- `NOISIA_CONNECTORS_ENABLED`
- `NOISIA_CONNECTOR_TRAFFIC_ENABLED`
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
