import { LayoutAnimation } from 'react-native';

/** Anima el próximo cambio de diseño (un desplegable que se abre, una fila nueva en la lista). */
export function animateLayout(duration = 220): void {
  try {
    LayoutAnimation.configureNext(LayoutAnimation.create(duration, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
  } catch {
    // sin animación, el cambio se ve igual
  }
}
