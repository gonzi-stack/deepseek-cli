---
name: deepseek-architect
description: Diseño de algo nuevo con varias partes, o refactors, migraciones y extensiones de código que ya funciona.
---

# Arquitectura

## Algo nuevo
- Definí entradas, salidas, efectos y qué queda afuera.
- Fijá los contratos entre módulos antes de implementarlos.
- Listá los fallos: dependencia caída, dato ausente, doble ejecución, concurrencia.
- Proponé la opción más simple. En decisiones caras de revertir, mencioná la alternativa descartada y cuándo convendría.

## Código existente
- Averiguá por qué está así y quién depende de él.
- Refactor no cambia comportamiento. Si cambia, decilo y actualizá a todos los que llaman.
- Asegurá el comportamiento con tests antes de tocar, y avanzá en pasos que dejen todo funcionando.
- En migraciones, definí cómo volver atrás.
