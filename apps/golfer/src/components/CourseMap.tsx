// A drawn map of Chicago's west suburbs with the Loopr courses on it.
// Drawn with plain views so it works the same on iPhone, Android and web, with no map account needed.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import type { Course } from '../lib/api';

const BOUNDS = { north: 42.1, south: 41.6, west: -88.37, east: -87.9 };

// Main highways, as [lat, lng] points, so golfers can get their bearings.
const ROADS: { name: string; pts: [number, number][]; major?: boolean }[] = [
  { name: 'I-88', major: true, pts: [[41.76, -88.37], [41.80, -88.2], [41.83, -88.0], [41.85, -87.9]] },
  { name: 'I-355', major: true, pts: [[41.6, -88.07], [41.75, -88.04], [41.88, -88.02], [41.97, -88.0]] },
  { name: 'I-55', major: true, pts: [[41.6, -88.2], [41.7, -88.03], [41.79, -87.9]] },
  { name: 'I-90', major: true, pts: [[42.07, -88.37], [42.04, -88.2], [41.99, -87.9]] },
  { name: 'I-294', major: true, pts: [[41.6, -87.92], [41.85, -87.93], [42.1, -87.91]] },
  { name: 'IL-59', pts: [[41.6, -88.2], [42.1, -88.2]] },
  { name: 'Roosevelt Rd', pts: [[41.86, -88.37], [41.86, -87.9]] },
  { name: 'North Ave', pts: [[41.91, -88.37], [41.91, -87.9]] },
  { name: 'Ogden Ave', pts: [[41.72, -88.3], [41.78, -88.1], [41.82, -87.9]] },
  { name: 'Randall Rd', pts: [[41.7, -88.35], [42.1, -88.35]] },
];
const WATER: [number, number][] = [[42.1, -88.29], [41.95, -88.31], [41.8, -88.31], [41.6, -88.24]]; // Fox River
const TOWNS: [string, number, number][] = [
  ['Elgin', 42.035, -88.29], ['Wheaton', 41.866, -88.107], ['Naperville', 41.75, -88.15],
  ['Downers Grove', 41.79, -88.01], ['Oak Brook', 41.84, -87.93], ['Bolingbrook', 41.7, -88.07],
];

type Size = { w: number; h: number };

function project(lat: number, lng: number, { w, h }: Size) {
  // Keep the map's proportions right and fit every course on screen.
  const kmW = (BOUNDS.east - BOUNDS.west) * 83;
  const kmH = (BOUNDS.north - BOUNDS.south) * 111;
  const scale = Math.min(w / kmW, h / kmH) * 0.92;
  const ox = (w - kmW * scale) / 2;
  const oy = (h - kmH * scale) / 2;
  return { x: ox + (lng - BOUNDS.west) * 83 * scale, y: oy + (BOUNDS.north - lat) * 111 * scale };
}

function Segment({ a, b, color, width }: { a: { x: number; y: number }; b: { x: number; y: number }; color: string; width: number }) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute', left: (a.x + b.x) / 2 - len / 2, top: (a.y + b.y) / 2 - width / 2,
        width: len, height: width, backgroundColor: color, borderRadius: width,
        transform: [{ rotate: `${angle}rad` }],
      }}
    />
  );
}

function Pulse({ x, y }: { x: number; y: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute', left: x - 60, top: y - 60, width: 120, height: 120, borderRadius: 60,
        backgroundColor: '#000', opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1.6] }) }],
      }}
    />
  );
}

export default function CourseMap({ courses, selectedId, onSelect, pulse, nearby, focus }: {
  courses: Course[];
  selectedId?: number | null;
  onSelect?: (c: Course) => void;
  pulse?: boolean;
  nearby?: Record<number, number>;
  /** Zoom in around the selected course. */
  focus?: boolean;
}) {
  const [size, setSize] = useState<Size | null>(null);
  const onLayout = (e: LayoutChangeEvent) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });

  const selected = courses.find((c) => c.id === selectedId);
  const zoom = focus && selected?.lat != null ? 2.2 : 1;
  let shift = { x: 0, y: 0 };
  if (size && zoom > 1 && selected?.lat != null && selected.lng != null) {
    const p = project(selected.lat, selected.lng, size);
    shift = { x: size.w / 2 - p.x, y: size.h * 0.45 - p.y };
  }
  const at = (lat: number, lng: number) => {
    const p = project(lat, lng, size!);
    const cx = size!.w / 2, cy = size!.h * 0.45;
    if (zoom === 1) return p;
    return { x: cx + (p.x + shift.x - cx) * zoom, y: cy + (p.y + shift.y - cy) * zoom };
  };

  return (
    <View style={st.map} onLayout={onLayout} accessibilityLabel="Map of courses">
      {size && (
        <>
          {WATER.slice(1).map((pt, i) => <Segment key={`w${i}`} a={at(...WATER[i])} b={at(...pt)} color="#bcdcf2" width={5 * Math.sqrt(zoom)} />)}
          {ROADS.flatMap((r) => r.pts.slice(1).map((pt, i) => {
            let a = at(...r.pts[i]);
            let b = at(...pt);
            // Run the ends of each road off the edge of the map.
            const far = (from: { x: number; y: number }, to: { x: number; y: number }) =>
              ({ x: to.x + (to.x - from.x) * 20, y: to.y + (to.y - from.y) * 20 });
            if (i === 0) a = far(b, a);
            if (i === r.pts.length - 2) b = far(a, b);
            return <Segment key={`${r.name}${i}`} a={a} b={b} color={r.major ? '#ffffff' : '#fbfbfb'} width={(r.major ? 7 : 3.5) * Math.sqrt(zoom)} />;
          }))}
          {TOWNS.map(([name, lat, lng]) => {
            const p = at(lat, lng);
            return <Text key={name} style={[st.town, { left: p.x - 50, top: p.y - 8 }]}>{name}</Text>;
          })}
          {courses.filter((c) => c.lat != null && c.lng != null).map((c) => {
            const p = at(c.lat!, c.lng!);
            const isSel = c.id === selectedId;
            return (
              <View key={c.id} style={{ position: 'absolute', left: p.x, top: p.y }}>
                <View pointerEvents="none" style={[st.green, { left: -14 * zoom, top: -14 * zoom, width: 28 * zoom, height: 28 * zoom, borderRadius: 14 * zoom }]} />
                {isSel && pulse && <Pulse x={0} y={0} />}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={c.name}
                  onPress={() => onSelect?.(c)}
                  hitSlop={12}
                  style={[st.pin, isSel && st.pinSel]}
                >
                  <View style={[st.pinDot, isSel && { backgroundColor: '#fff' }]} />
                </Pressable>
                {isSel && (
                  <View pointerEvents="none" style={[st.label, isSel ? st.labelSel : null]}>
                    <Text style={[st.labelText, isSel && { color: '#fff', backgroundColor: '#000' }]} numberOfLines={1}>
                      {c.name}{isSel && nearby?.[c.id] ? ` · ${nearby[c.id]} caddies` : ''}
                    </Text>
                  </View>
                )}
              </View>
            );
          })}
        </>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  map: { flex: 1, backgroundColor: '#eef0ee', overflow: 'hidden' },
  town: { position: 'absolute', width: 100, textAlign: 'center', fontSize: 11, color: '#8d948f', fontWeight: '600' },
  green: { position: 'absolute', backgroundColor: '#cfe8d2' },
  pin: { position: 'absolute', left: -9, top: -9, width: 18, height: 18, borderRadius: 4, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  pinSel: { left: -13, top: -13, width: 26, height: 26, borderRadius: 6 },
  pinDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#fff' },
  label: { position: 'absolute', top: 12, left: -110, width: 220, alignItems: 'center' },
  labelSel: { top: 18 },
  labelText: { fontSize: 11, fontWeight: '700', color: '#000', backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
});
