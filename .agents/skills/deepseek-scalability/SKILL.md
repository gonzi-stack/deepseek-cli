---
name: deepseek-scalability
description: Auditoría de escalabilidad, complejidad Big O y comportamiento bajo concurrencia o volumen alto. Usar al diseñar endpoints, estructuras en memoria, queries o cuando el usuario pregunta si la app aguanta crecimiento o muchos usuarios.
---

# Escalabilidad y Big O

Diseñá proporcional al objetivo real (100, 10k o 1M usuarios). Si el usuario no indicó el volumen objetivo, declará explícitamente el supuesto (ej. "asumo uso local / pocos miles de registros") antes de auditar. No agregues microservicios, Redis, sharding ni colas en un MVP que no los necesita.

1. **Separar Big O de concurrencia.** Big O mide cómo crece tiempo/memoria según los datos (`n`), no usuarios por segundo. Revisá los dos planos por separado.
2. **Complejidad en rutas calientes.** Buscá `O(n²)` ocultos (`includes`/`find`/`filter` dentro de bucles), lecturas completas en memoria y estructuras globales sin límite de tamaño o TTL. Preferí `Map`/`Set` (`O(1)`) e índices (`O(log n)`).
3. **Cuellos de botella de escala.** Revisá N+1, falta de índices, falta de paginación, falta de timeouts/límites de body, pools de conexiones, bloqueos síncronos en el event loop y *race conditions*.
4. **Nivel acorde al tráfico.** Proponé primero lo simple que rinde (índice, paginación, caché con invalidación clara, límite de concurrencia). Escalá a colas, réplicas o sharding solo si la métrica lo exige.
5. **Verificación medible.** Probá con un `n` grande sintético o carga puntual (`autocannon`, `k6`, `wrk`) y reportá qué se rompe primero y qué quedó sin medir.
