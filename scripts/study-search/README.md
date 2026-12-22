# Medición local de menciones.buscar

Ejecuta desde la raíz con dependencias instaladas, en un contenedor desechable de PostgreSQL 17 con pgvector. Usa una base vacía noisia_mfp_ci en 127.0.0.1:5432 con usuario postgres. Configura DATABASE_URL para ese contenedor y CONTAINER con su nombre. La carga necesita acceso de superusuario por socket local dentro del contenedor. No usa workers ni proveedores.

```sh
export NOISIA_MFP_PG_CI=true GITHUB_ACTIONS=true DATABASE_SSL=false
export NOISIA_DB_SMOKE_RESET_SCHEMA=true NOISIA_DB_SMOKE_EMULATE_SUPABASE_ROLES=true NOISIA_STUDY_AGENT_ENABLED=true
node -e 'const u=new URL(process.env.DATABASE_URL); if(u.host!=="127.0.0.1:5432" || u.pathname!=="/noisia_mfp_ci" || u.search) process.exit(1)' && corepack pnpm --filter @noisia/db db:smoke:migrations
node --import tsx --test scripts/study-search/setup.ts
docker exec -i "$CONTAINER" psql -U postgres -d noisia_mfp_ci -v lo=204 -v hi=200000 < scripts/study-search/load.sql
```

La marca sintética tiene un estudio de 2026 en America/Mexico_City. La carga añade textos largos compresibles, atributos, importaciones y respuestas de voz. Suspende los disparadores sólo durante esa transacción local. Comprueba el recuento inicial y ejecuta ANALYZE. Para una prueba rápida usa hi=12000.

Ejecuta en serie las cinco mediciones. Después repite la carga con lo=200000 e hi=1000000 y vuelve a ejecutar las mediciones. Se esperan 49 949 y 249 949 coincidencias de rostizado en cada tamaño anual.

```sh
node --import tsx scripts/study-search/measure.ts year engagement
node --import tsx scripts/study-search/measure.ts month engagement
node --import tsx scripts/study-search/measure.ts recent engagement
node --import tsx scripts/study-search/measure.ts year fecha
node --import tsx scripts/study-search/measure.ts year sparse
python3 scripts/study-search/summary.py .data/study-search/engagement-200000-year.json
```

El guion llama al lector real con diez resultados. year cubre el año completo, month cubre enero y recent reproduce los últimos 30 días del corte. sparse busca «10000» y exige una sola fila con 10 000 interacciones. Para comparar con la base del PR, copia esta carpeta a un checkout de esa base y usa el mismo contenedor ya cargado.

La consola distingue la solicitud completa de la última consulta. El lector mantiene su límite de 15 s por sentencia. Si vence, el proceso termina con error. El diagnóstico EXPLAIN ANALYZE vuelve a ejecutar únicamente la última consulta capturada en una transacción independiente de solo lectura con un límite de 300 s. Los planes, SQL y parámetros quedan en .data/study-search. Los tiempos dependen del equipo, la caché y la distribución de los textos.

### Comprobación de 30 días a un millón

Al ejecutar `recent engagement` con 1 000 000 de menciones, el guion comprueba también las diez interacciones en orden descendente a partir de las reglas de `load.sql`. Del 2 al 31 de diciembre de 2026 hay 20 543 coincidencias sintéticas de «rostizado». El presupuesto de 8 000 ms se aplica a la solicitud completa del lector. El diagnóstico posterior con EXPLAIN queda fuera del presupuesto y se guarda aun si la medición lo rebasa.

Para verificar el orden y el límite sin iniciar PostgreSQL, ejecuta `node --import tsx --test scripts/study-search/recent.test.ts`. Esta prueba usa tiempos simulados y deja la medición real para el contenedor local.
