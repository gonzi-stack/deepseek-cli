---
name: deepseek-property-testing
description: Escribir tests basados en propiedades (invariantes) que prueban miles de casos sin escribir cada ejemplo a mano. Usar en parsers, serializadores, cálculos, validaciones, dinero, permisos o funciones puras con muchos bordes.
---

# Property-based testing

En vez de escribir decenas de casos manuales, definí invariantes que deban cumplirse para cualquier entrada válida y dejá que la librería genere y reduzca contraejemplos.

- **Herramienta según stack:**
  - JS/TS: `fast-check`
  - Python: `Hypothesis`
  - Rust: `proptest`
- **Propiedades útiles:** ida y vuelta (`decode(encode(x)) === x`), idempotencia (`f(f(x)) === f(x)`), invariantes de negocio (totales >= 0, orden preservado, permisos nunca escalan), equivalencia contra una implementación simple de referencia.
- **Acotá los generadores** a entradas válidas y bordes reales (vacío, unicode, límites numéricos, duplicados).
- **Guardá la semilla o el caso mínimo** cuando encuentre un fallo y convertilo en test de regresión puntual.
- **No lo fuerces** en UI, CRUD trivial ni tests de integración lentos: ahí rinden mejor tests de ejemplo.
- Corré la suite y reportá qué invariante se probó, cuántas corridas ejecutó y el resultado real.
