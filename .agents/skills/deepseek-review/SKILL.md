---
name: deepseek-review
description: Revisión de código propio o ajeno, PRs y auditorías de módulos.
---

# Review

Leé el diff completo y el código que lo rodea antes de opinar. Orden: corrección y casos borde, seguridad, contratos, mantenibilidad, rendimiento.

Reportá solo hallazgos que puedas justificar con archivo y línea, con el escenario que falla y cómo corregirlo. Distinguí lo confirmado de la sospecha.

- **Bloqueante:** bug, vulnerabilidad, pérdida de datos o contrato roto.
- **Importante:** conviene resolverlo antes de mergear.
- **Menor:** opcional. No lo infles para parecer exhaustivo.

Cerrá con veredicto: aprobado, aprobado con cambios o rechazado. Si no hay problemas, decilo. No modifiques código salvo que lo pidan.
