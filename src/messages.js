// Textos de indicaciones (puro, sin DOM).
// `issues` viene de validateFace() en coordenadas de la imagen sin espejar.

/**
 * @param {string[]} issues
 * @param {'webcam'|'editor'} context
 * @param {{ mirrored?: boolean }} [opts]  En webcam, si la vista previa está en espejo.
 */
export function hintsFor(issues, context, { mirrored = true } = {}) {
  return issues.map((issue) => hintText(issue, context, mirrored)).filter(Boolean);
}

function hintText(issue, context, mirrored) {
  if (issue === 'noFace') {
    return context === 'webcam' ? 'No se detecta la cara: mírate de frente a la cámara' : 'No se detectó ninguna cara en la imagen';
  }

  if (context === 'editor') {
    // En el editor se mueve el recuadro, no la persona.
    return {
      faceTooSmall: 'Achica el recuadro (la cara queda pequeña)',
      faceTooLarge: 'Agranda el recuadro (la cara queda grande)',
      faceTooLeft: 'Mueve el recuadro a la izquierda',
      faceTooRight: 'Mueve el recuadro a la derecha',
      faceTooHigh: 'Mueve el recuadro hacia arriba (los ojos quedan por encima de la línea central)',
      faceTooLow: 'Mueve el recuadro hacia abajo (los ojos quedan por debajo de la línea central)',
    }[issue];
  }

  // Webcam. La cara "a la izquierda de la imagen" (sin espejar) es el lado
  // derecho de la persona: en espejo debe moverse hacia SU izquierda.
  switch (issue) {
    case 'faceTooSmall':
      return 'Acércate a la cámara';
    case 'faceTooLarge':
      return 'Aléjate de la cámara';
    case 'faceTooLeft':
      return mirrored ? 'Muévete a tu izquierda' : 'Gira la cámara hacia la izquierda';
    case 'faceTooRight':
      return mirrored ? 'Muévete a tu derecha' : 'Gira la cámara hacia la derecha';
    case 'faceTooHigh':
      // Subir la cámara hace que la cara baje en la imagen.
      return 'Tus ojos están por encima de la línea central: sube un poco la cámara (o agáchate un poco)';
    case 'faceTooLow':
      return 'Tus ojos están por debajo de la línea central: baja un poco la cámara (o enderézate)';
    default:
      return null;
  }
}
