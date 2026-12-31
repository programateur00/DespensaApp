import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './text';
import type { MealTotals } from '../core/foodMatch';
import { formatMicro, hasMicros, MICROS, nrvPercent } from '../core/micros';
import { Icon } from './icons';
import { animateLayout } from './motion';
import { LabelRow, LabelTable } from './kit';
import { colors, space, type, themed } from './theme';

const fmt = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/**
 * Desplegable bajo los macros: grasas saturadas, azúcares, fibra, sal, vitaminas y minerales.
 * Solo cuenta lo que los productos traen en su ficha; lo que no se conoce no se inventa.
 */
export function MoreNutrients({ totals, testID = 'more-nutrients' }: { totals: MealTotals; testID?: string }) {
  const [open, setOpen] = useState(false);
  const toggle = () => {
    animateLayout();
    setOpen((o) => !o);
  };

  const basicList: { key: string; label: string; value: number | undefined }[] = [
    { key: 'satfat', label: 'Grasas saturadas', value: totals.saturatedFat },
    { key: 'sugars', label: 'Azúcares', value: totals.sugars },
    { key: 'fiber', label: 'Fibra', value: totals.fiber },
    { key: 'salt', label: 'Sal', value: totals.salt },
  ];
  const basics: LabelRow[] = basicList
    .filter((r): r is { key: string; label: string; value: number } => typeof r.value === 'number')
    .map((r) => ({ key: r.key, label: r.label, values: [`${fmt(r.value)} g`] }));

  const microRows = (group: 'vitamin' | 'mineral'): LabelRow[] =>
    MICROS.filter((d) => d.group === group && typeof totals.micros?.[d.key] === 'number').map((d) => {
      const v = totals.micros![d.key] as number;
      return { key: d.key, label: d.label, values: [formatMicro(d, v), `${nrvPercent(d, v)} %`] };
    });

  const vitamins = microRows('vitamin');
  const minerals = microRows('mineral');
  const nothing = basics.length === 0 && !hasMicros(totals.micros);

  return (
    <View style={st.wrap} testID={testID}>
      <Pressable
        testID={`${testID}-toggle`}
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={open ? 'Ocultar vitaminas y más nutrientes' : 'Ver vitaminas y más nutrientes'}
        style={st.toggle}
      >
        <Text style={st.toggleText}>{open ? 'Ocultar vitaminas y más' : 'Ver vitaminas y más'}</Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} color={colors.text} size={20} />
      </Pressable>

      {open && (
        <View style={st.body} testID={`${testID}-body`}>
          {nothing ? (
            <Text style={st.empty} testID={`${testID}-empty`}>
              Aún no hay datos. Salen de la ficha de cada producto que has comido (OpenFoodFacts los trae a veces).
            </Text>
          ) : (
            <>
              {basics.length > 0 && <LabelTable title="Más nutrientes" headers={[]} rows={basics} testID={`${testID}-basics`} />}
              {vitamins.length > 0 && (
                <View style={basics.length > 0 ? st.gap : undefined}>
                  <LabelTable title="Vitaminas" headers={['hoy', '% VRN']} rows={vitamins} testID={`${testID}-vitamins`} />
                </View>
              )}
              {minerals.length > 0 && (
                <View style={vitamins.length > 0 || basics.length > 0 ? st.gap : undefined}>
                  <LabelTable
                    title="Minerales"
                    headers={['hoy', '% VRN']}
                    rows={minerals}
                    testID={`${testID}-minerals`}
                    footer={<Text style={st.note}>VRN = valor de referencia diario de la UE.</Text>}
                  />
                </View>
              )}
              <Text style={st.note}>Solo suma los productos que traen estos datos; el resto no cuenta.</Text>
            </>
          )}
        </View>
      )}
    </View>
  );
}

const st = themed(() =>
  StyleSheet.create({
    wrap: { marginTop: space.md },
    toggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 48,
      paddingHorizontal: space.md,
      borderRadius: 12,
      backgroundColor: colors.cardHigh,
    },
    toggleText: { ...type.bodyStrong, color: colors.text },
    body: { marginTop: space.md },
    gap: { marginTop: space.md },
    empty: { ...type.small, color: colors.textSecondary },
    note: { ...type.micro, color: colors.muted, marginTop: 8 },
  }),
);
