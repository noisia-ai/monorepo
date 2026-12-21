# El escritor y la publicación de estudios · 20 de diciembre

## Objetivo y límites

Un estudio sobre precios puede pasar del plan al PDF y al PPTX sin perder las palabras de las personas. Los campos internos se excluyen al formar las cargas. El escritor puede corregirse una vez con el saldo de la misma reserva. El equipo entiende un rechazo y el cliente sólo recibe la publicación que puede abrir.

Usar datos sintéticos y proveedores simulados en CI. Las verificaciones de base usan el PostgreSQL desechable del recorrido. No hay cambios de esquema ni operaciones en ambientes compartidos.

## Progreso y orden de integración

1. A, #786. Filtro compartido en `conversation-prose.ts`, validación contra hechos y pruebas bilingües. Integrado.
2. B, #787. Una corrección en `author.ts` y dos liquidaciones en `study-revisions.ts`. El segundo envío se autoriza al liquidar el primero.
3. C, #788. El recibo guarda campo y regla. La vista de equipo traduce la causa y vuelve a ofrecer la escritura. Un envío incierto exige conciliación.
4. D, #789. Mercado congelado del estudio, en su defecto países de la marca. El selector renueva la oferta. La revisión conserva el idioma del trabajo.
5. E. Enlace por estudio, estado de la edición activa, aviso del plan y comparación de motivos. La ruta de corridas sirve la primera lectura en HTML y luego refresca mediante la API. El registro estratégico permanece en `/studies/manage?registry=1`.

## Sorpresas y decisiones

- Una cuenta social, un símbolo de comparación o el nombre del proveedor de escucha pueden ser conversación normal del equipo. Las restricciones editoriales se aplican sobre la base común sólo al escribir el estudio.
- Una corrección sin saldo suficiente termina en rechazo. El segundo trabajo conserva la referencia al primero y su propio recibo. No se repite un envío incierto. Reintentar desde la pantalla sólo abre una nueva oferta.
- El idioma de la interfaz puede diferir del de la entrega. No se incluye la configuración mutable de la marca en la huella de las evidencias. La tabla de la encuesta y la respuesta que la lee deben coincidir en el idioma de la edición.
- El motor llama `published` a una medición terminada. Para mostrar la etiqueta de publicación se exige una revisión de ese estudio en una publicación vigente de la misma marca, organización y espacio.
- El aviso vive en Estudios y Corridas. Se muestra mientras el plan espera revisión. La similitud compara palabras de las definiciones guardadas. La tabla se pliega si hay más de seis pares.

## Resultado y retrospectiva

La comprobación reproducible vive en `scripts/journey/guided.mjs`, `edition.mjs`, `study-chat.mjs` y `browser.mjs`. El recorrido comprueba aperturas directas, dos revisiones, medición, elección de idioma, rechazo, corrección, edición, publicación, archivos, lectura y retirada en Chromium y WebKit a 1440 y 390 px. Para el segundo plan se simula la sugerencia residual con `supplementStudyBook` y el relevo real del trabajo. El corpus pequeño no permite comprobar la detección de otro grupo a escala real.

La evidencia de cada revisión es el resultado de `verify`, `migrated-schema` y `journey` en su PR. Los recibos se comprueban en la base de CI y los archivos se comparan con la edición sellada. Un recorrido sintético no mide la calidad editorial de una respuesta real.
