# Alineación local de T&B

Ejecutar con Python 3 desde esta carpeta. El programa no abre conexiones. Trabajar con copias privadas de la referencia y del resultado ya autorizado.

```sh
python3 -B test_compare.py
python3 -B compare.py referencia.json publicado.json ensayo-01 --redact excluir.txt
```

Una referencia por estudio. Se admite una lista JSON con nombre, dirección y capa, o un objeto con motivos. El resultado puede ser el objeto output publicado. Se descartan citas, enlaces, personas e identificadores de las fichas salvo lo que aparezca dentro del nombre. Poner nombres privados y marcas en excluir.txt, uno por línea, y revisar la anonimización antes de distribuir las copias. No subir insumos ni resultados al repositorio.

El parecido del nombre propone pares uno a uno sin usar dirección ni capa. Se usa el mayor entre Jaccard de palabras y similitud de secuencia. El umbral exploratorio de 0,58 no prueba equivalencia. Corregir sin ver el puntaje de dirección mediante `--overrides pares.json` con un objeto que asigna índices de referencia a índices de resultado desde cero o null si falta. El archivo private.json conserva clave, alineación, ausentes y cobertura sobre el total de referencia. Las coincidencias de capa y dirección se dividen por found. El reparto publicado se convierte en dirección mayoritaria y los empates en mixta.

Dos jueces y el fundador reciben cada uno exclusivamente su archivo. A y B y los motivos se barajan de manera independiente. Puntuar por separado amplitud, dirección y capa del libro, anotar la razón y elegir A o B antes de revelar las claves. Para reproducir el orden pasar --seed con un entero. Guardar ensayos separados para cada estudio, con resultados versionados y las tres evaluaciones. Sin corrida real aún.
