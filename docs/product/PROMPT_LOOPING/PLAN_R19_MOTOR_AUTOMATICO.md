# R19 · El motor procesa solo las menciones nuevas

ExecPlan vivo. Encargo del auditor del 18 de diciembre de 2026. Sólo develop y UAT.

## Objetivo

Hoy, cuando una marca que ya tiene mapa recibe menciones (un archivo importado o un conector), una persona tiene que
volver tres veces: pedir los vectores de lo nuevo, sumar la carga al mapa y clasificarla, y preguntar la Escucha de lo
nuevo. Debe pasar solo, con tope automático y recibo, con un interruptor por marca encendido por omisión.

## Qué existía y se reutiliza

- La preparación del texto ya se pide sola cuando el corpus cambia (`scheduleSignalWorkspaceCorpusPreparationV1`).
- «Sumar la carga al mapa» ya es una fila que toma un worker (`signal_mass_labeling_extension_requests`): extiende el
  mapa, pide clasificar lo nuevo bajo el tope del servidor y, al terminar, el mapa extendido sustituye al que sirve.
- La pasada de Escucha ya pregunta sólo lo pendiente y fija su tope desde el estimado.
- El tope que pausa y «Continuar» ya existen para la clasificación y para la Escucha. La ficha de tópicos (0317) ya se
  rehace sola cuando cambian las pertenencias. Los recibos de uso (0342) salen de disparadores sobre las llamadas.

Lo que faltaba era quien encadenara los pasos. Dos piezas no se pedían nunca solas: los vectores de una carga nueva y
el traspaso de las respuestas al mapa extendido, que sólo existía como comando de operador.

## Diseño

Un turno del worker, cada minuto (`advanceSignalAutomaticProcessingV1`), mira las marcas servidas desde un mapa con el
interruptor encendido y arranca el siguiente paso de cada una:

1. **Vectores** de lo nuevo, si faltan, bajo el tope automático calculado del estimado.
2. **Extensión**: deja la misma solicitud que deja el botón. La toma el mismo worker.
3. **Escucha**: cuando el mapa que pidió el motor ya es el que sirve, traspasa a ese mapa las respuestas que las
   menciones ya tenían y pide una pasada, que pregunta sólo lo que trajo la carga.

Reglas:

- **En nombre de quién.** El motor repite lo que una persona ya pidió una vez para esa marca, a nombre de la última que
  pidió ese mismo paso. Cada paso vuelve a comprobar sus permisos, igual que cuando aprieta el botón. Si nadie lo pidió
  nunca, el paso queda para una persona.
- **Una vez por carga.** Cada paso que el motor arranca queda en `signal_automatic_processing_steps` con aquello para lo
  que se arrancó. La fila se escribe antes de pedir el paso: si el worker muere en medio, el siguiente la encuentra y
  vuelve a pedir con la misma llave y la misma persona. Un rechazo guarda su motivo y no se reintenta cada minuto.
- **Una pausa no rompe la cadena.** Una corrida de vectores que se detiene por su tope, o por lo que sea, no es un
  rechazo: la marca espera. «Continuar» es de una persona; cuando la corrida termina, el motor sigue con la carga.
- **Nadie acapara el turno.** Se mira primero la marca que lleva más tiempo sin mirarse
  (`signal_automatic_processing_turns`), que además guarda qué espera cada una. Lo que falla para una marca se anota y
  el turno sigue con las demás.
- **Esperar no es fallar.** Si hay una pasada o una clasificación en curso, o el proveedor está apagado, no se guarda
  nada y el siguiente turno vuelve a mirar.
- **Sólo lo que el motor empezó.** La Escucha automática sigue a una extensión pedida por el motor. Una extensión pedida
  a mano la continúa quien la pidió.
- **Lo que ya esperaba.** La migración marca las cargas que ya estaban esperando al desplegar: no se arrancan por el
  despliegue. La siguiente carga de la marca las procesa junto con la nueva. Apagar y encender el interruptor de la
  marca olvida esa marca y los rechazos.
- **Interruptor.** Por marca, encendido si no hay fila (`signal_automatic_processing_switches`). Lo cambia un
  administrador de Noisia. `NOISIA_AUTOMATIC_PROCESSING_ENABLED=false` apaga el turno de todo el worker.

## Progreso

- [x] Mapa del camino manual, del tope, de los recibos y de las colas.
- [x] Migración 0347, orquestador, turno del worker y pruebas con proveedores simulados.
- [x] Correcciones de la revisión del auditor y pruebas con PostgreSQL desechable en CI.
- [x] Ensayo contra UAT dentro de una transacción deshecha: migración, cerca de las cargas que ya esperaban y cuatro
      turnos con las solicitudes reales de vectores y de extensión.
- [x] Segundo PR: interruptor por marca en Ajustes de la cuenta de Noisia; traspaso de respuestas hecho por el worker,
      una vez por mapa (migración 0349), también para la pasada pedida a mano; recibo de uso de los vectores
      (migración 0348, la función de 0344 con una rama más).
- [ ] Prueba en UAT con una importación pequeña, después del despliegue del auditor.

## Sorpresas y descubrimientos

- En UAT las cuatro marcas servidas desde un mapa tenían una carga esperando, ya preparada. Sin la cerca, el despliegue
  habría arrancado vectores, extensión y clasificación en las cuatro a la vez.
- El traspaso de respuestas al mapa extendido no lo llamaba ninguna pantalla. Quien pedía a mano la pasada después de
  una carga volvía a preguntar todas las menciones que ya tenían respuesta. Corregido en el segundo PR: lo hace el
  worker cuando el mapa extendido empieza a servir y, en todo caso, al empezar cualquier pasada sobre ese mapa.
- Los vectores no dejaban recibo en `noisia_usage_events`. Corregido en el segundo PR con un disparador sobre sus
  llamadas.
- 25 archivos de prueba de Studio no los corre ninguna suite. Pasó a la cola de Codex como guardia.

## Registro de decisiones

- 18-dic-2026 · El turno es sin estado propio salvo el registro de pasos: la decisión sale de lo que ya hay en la base
  (revisión del corpus, mapa de la familia, solicitudes) y las llaves de cada solicitud son las mismas para la misma
  carga, así que dos workers a la vez dejan una sola.
- 18-dic-2026 · No se engancha al final de la importación: la revisión del corpus ya cambia con cada archivo y cada
  conector, y un turno por minuto cubre los dos sin tocar sus trabajos.
- 18-dic-2026 · El turno arranca junto al que toma las solicitudes de carga, no en la lista de arranque del worker, que
  tenía un PR abierto.

- 18-dic-2026 · Tras la revisión del auditor: orden rotativo por última mirada en vez de por fecha de cambio del
  corpus; un error sin nombre ya no corta el turno; la corrida de vectores detenida se espera en vez de rechazarse; la
  intención se escribe antes de pedir, y sólo un rechazo cierra el paso. Pruebas con PostgreSQL en la suite de
  etiquetado (`signal-automatic-processing.assertions.ts`).

- 18-dic-2026 · El traspaso de respuestas no tiene persona detrás: mueve respuestas entre mapas de la misma marca, no
  pregunta nada y no lee derechos. Se registra por mapa (`signal_listening_carries`) para no recorrerlo dos veces. Al
  empezar una pasada sobre el mapa, esa pasada no cuenta como algo que el traspaso deba esperar.
- 18-dic-2026 · Por instrucción del auditor, ya no hay ensayos contra la base de UAT, ni deshechos: las sentencias se
  prueban en el PostgreSQL desechable de CI.

## Resultado y retrospectiva

Pendiente hasta la prueba en UAT.
