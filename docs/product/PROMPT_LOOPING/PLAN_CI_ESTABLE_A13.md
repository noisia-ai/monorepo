# A.13 · Cierre de SQL y estabilidad de CI

## Progreso

El [cierre de SQL](https://github.com/noisia-ai/monorepo/pull/950) parte de develop con cero excepciones. La guardia falla incluso si reaparece el inventario vacío. El segundo PR reúne los cambios de CI para poder medirlos juntos sobre una única revisión. Recupera los overrides y el lockfile de #738 sin modificar los runtimes de las aplicaciones.

## Sorpresas y descubrimientos

- En [verify](https://github.com/noisia-ai/monorepo/actions/runs/51538944614/job/159282889550) se agotó el plazo a los 1,503 s. Sólo la instalación de pnpm tardó 4 s. Las pruebas consumieron 906 s, el build 323 s y los tipos 113 s. En 16 ejecuciones exitosas de PR del 24 de diciembre, las medianas respectivas de pruebas, build y tipos fueron 668.5, 284.5 y 88 s.
- [Galería](https://github.com/noisia-ai/monorepo/actions/runs/51536273320/job/159274219204) y [recorrido](https://github.com/noisia-ai/monorepo/actions/runs/51529199111/job/159251203017) agotaron 708 y 888 s descargando paquetes de Ubuntu 26.04 desde el espejo de Azure. Ni siquiera llegaron a descargar los navegadores.
- El [error de JSX](https://github.com/noisia-ai/monorepo/actions/runs/51536273347/job/159274219171) apareció con declaraciones de React 18 y 19 en el mismo grafo. La prueba recorre dependencias directas y transitivas con pnpm y falla con ambas versiones.

## Registro de decisiones

- Ejecutar el comando completo de pruebas en paralelo con los controles y el build. El nombre requerido `verify` sólo pasa si ambas tareas tienen éxito. Se conserva la comprobación del router compilado y el ensayo de release con develop y HEAD. El límite sigue en 25 minutos.
- Compartir la instalación entre los dos flujos de navegador en Ubuntu 24.04. Clave exacta por sistema, arquitectura, versión instalada de Playwright y motores. Instalar siempre las bibliotecas del sistema y comprobar las revisiones de los navegadores aun al restaurar caché.
- En la prueba de 30 transiciones, WebKit de CI usa renderizado por CPU. Tres pares de mediciones con el mismo código dieron máximos distintos. Cada fila corresponde a una revisión distinta.

| Revisión | Primer máximo (ms) | Cuadros de más de 34 ms | Segundo máximo (ms) |
| --- | ---: | ---: | ---: |
| b025304c0 | [121](https://github.com/noisia-ai/monorepo/actions/runs/51533620278/job/159265577249) | 2 de 429 | [45](https://github.com/noisia-ai/monorepo/actions/runs/51533620278/job/159272166667) |
| 34fb2152f | [111](https://github.com/noisia-ai/monorepo/actions/runs/51533740706/job/159265976128) | 1 de 425 | [51](https://github.com/noisia-ai/monorepo/actions/runs/51533740706/job/159272390325) |
| 61cc90c3a | [84](https://github.com/noisia-ai/monorepo/actions/runs/51529199173/job/159251203117) | 1 de 429 | [42](https://github.com/noisia-ai/monorepo/actions/runs/51529199173/job/159256734302) |

En tres recorridos locales previos al cambio, WebKit registró 26, 22 y 24 ms de máximo. La variación y la baja frecuencia apuntan a un pico aislado del ejecutor. Estos datos no descartan un problema puntual de dibujo. Por eso se conservan el máximo y el número de cuadros lentos y se registra cada transición lenta con su dirección, destino y tipo de control. Dos cuadros de 80 ms o más hacen fallar la prueba de WebKit por CPU en CI. Fuera de ese caso se mantienen los máximos previos. Siguen vigentes la proporción de cuadros lentos, el mínimo de muestras, la memoria, los gráficos y el número de transiciones.

## Resultado y retrospectiva

La prueba local con el árbol mixto falló y con los overrides pasó. La prueba sintética de un pico aislado falló con la regla anterior. Para validar en GitHub, ejecutar tres veces los cuatro flujos completos sobre el mismo SHA, incluyendo PostgreSQL 17, recorrido, galería y verify. Conservar enlaces y tiempos por intento en el PR. Un fallo interrumpe la serie. Queda fuera de la medición cualquier repetición selectiva de controles.
