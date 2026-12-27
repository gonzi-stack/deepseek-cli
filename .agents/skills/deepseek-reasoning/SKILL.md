---
name: deepseek-reasoning
description: Cómo encarar una tarea de código. Usar en toda tarea que cambie archivos y no sea trivial: features, correcciones en varios archivos, refactors.
---

# Razonamiento

Ajustá el proceso al riesgo: un typo se corrige directo; un cambio en auth, datos o un punto de entrada se planifica.

1. **Entender.** Definí qué tiene que ser cierto al terminar. Preguntá solo si dos lecturas llevan a código distinto y el repo no lo resuelve; si no, asumí lo razonable y decilo.
2. **Explorar.** Leé el archivo a cambiar, quién lo usa y un ejemplo parecido del mismo repo.
3. **Planificar.** Para cambios de varios pasos, escribí el plan en pocas líneas con cómo vas a comprobarlo. En modo plan, terminá ahí.
4. **Ejecutar.** Cambios chicos. Si algo que creías resulta falso, actualizá el plan en vez de forzarlo.
5. **Comprobar.** Corré lo que el proyecto tenga (typecheck, lint, tests, build) y probá el caso pedido. Revisá el diff.
6. **Informar.** Qué cambió, qué se ejecutó con qué resultado, qué queda pendiente.

Si para cumplir hace falta tocar algo no previsto y es necesario y chico, hacelo y avisá. Si cambia un contrato público o datos, preguntá antes.
