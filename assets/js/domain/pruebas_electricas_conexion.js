// PRUEBAS ELÉCTRICAS — ¿en qué conexión se ensayó? · dominio puro
// Archivo aparte a propósito: lo usan un módulo viejo y uno nuevo, y así ninguno depende de un
// nombre que la copia guardada del otro en el navegador no traiga (L-102).

/** Las pruebas cuyo valor cambia con la conexión en que esté el equipo. */
export const POR_CONEXION = new Set(['excitacion', 'relacion', 'resistencia']);
/** 'delta', 'estrella' u 'otra' (el informe no la dice). */
export const conexion = (config) => (/delta/i.test(config || '') ? 'delta' : /estrella/i.test(config || '') ? 'estrella' : 'otra');
