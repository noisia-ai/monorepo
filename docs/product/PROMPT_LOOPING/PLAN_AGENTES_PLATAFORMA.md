# Agentes de plataforma y estudio navegable

## Progreso

1. Configuraciones, habilidades, ADR 035 y sesiones fijadas por versión. Validar contratos en el simulador y con las 144 evaluaciones.
2. Asociar la memoria y los archivos al ámbito de la marca. Comprobar el aislamiento y la baja. Procesar tareas lentas e hilos y deduplicar avisos firmados.
3. Recorrer el estudio completo en una vista continua y probar escritorio y celular en ambos motores.

## Sorpresas y descubrimientos

El SDK 1.14.0 reconoce las memorias, los agentes múltiples y mensajes de sistema, pero carece de async_tools. El SDK 1.22.0 está fijado y admite las cuatro funciones. El servidor sólo permite mensajes de usuario y outcomes al crear una sesión.

## Registro de decisiones

Aplicar ADR 035. Mantener la reserva antes de trabajo pagado. Validar versiones, alcances y entorno aún en simulación. La entrega no necesita llamar a ninguna cuenta de proveedor.

## Resultado y retrospectiva

El registro del auditor conserva las ejecuciones, límites de la simulación y riesgos de activación. No aplicar la migración ni el manifiesto desde el entorno de desarrollo.
