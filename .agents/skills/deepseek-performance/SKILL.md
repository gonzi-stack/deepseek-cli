---
name: deepseek-performance
description: Lentitud, consumo de memoria o CPU, queries pesadas y diseño para volumen.
---

# Rendimiento

1. Definí la métrica y el objetivo (p95, memoria, tamaño del bundle).
2. Medí antes: profiler, tiempos, `EXPLAIN`. Sin medición no hay cuello de botella, hay sospecha.
3. Atacá primero lo grande: algoritmo, N+1, índices, trabajo repetido, E/S en serie.
4. Un cambio por vez; volvé a medir en las mismas condiciones.
5. Verificá que la salida sea la misma y reportá antes y después.

Cachear implica definir cómo se invalida. Si la mejora no compensa la complejidad, revertila.
