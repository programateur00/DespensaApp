import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './text';
import { macrosForAmount } from '../core/nutrition';
import type { Product } from '../core/types';
import { MacroRow } from './kit';
import { colors, radius, space, type, themed } from './theme';

const SOURCE_LABEL: Record<Product['source'], string> = {
  openfoodfacts: 'OpenFoodFacts',
  label_ocr: 'Tabla del envase (OCR)',
  label_llm: 'Tabla del envase (IA)',
  manual: 'Introducido a mano',
  generic: 'Valor medio (tabla de alimentos frescos)',
};

const toTotals = (m: { kcal: number | null; protein: number | null; fat: number | null; carbs: number | null }) => ({
  kcal: m.kcal ?? 0,
  protein: m.protein ?? 0,
  fat: m.fat ?? 0,
  carbs: m.carbs ?? 0,
});

/** Macros de un producto por 100 g/ml y, si se conoce el envase, por envase completo. */
export function ProductCard({ product }: { product: Product }) {
  const unit = product.basis;
  return (
    <View style={styles.card} testID="product-card">
      <Text style={styles.sectionTitle}>{`Por 100 ${unit}`}</Text>
      <MacroRow compact macros={toTotals(product.macros100g)} />
      {product.packageSize !== null && (
        <>
          <Text style={styles.sectionTitle}>{`Envase completo (${product.packageSize} ${unit})`}</Text>
          <MacroRow compact macros={toTotals(macrosForAmount(product.macros100g, product.packageSize))} />
        </>
      )}
      <Text style={styles.source}>{`Fuente: ${SOURCE_LABEL[product.source]}`}</Text>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { backgroundColor: colors.cardHigh, borderRadius: radius.md, padding: space.md, marginTop: space.md },
  sectionTitle: { ...type.caption, color: colors.muted, marginTop: space.sm, marginBottom: 6 },
  source: { ...type.micro, color: colors.muted, marginTop: space.md },
}));
