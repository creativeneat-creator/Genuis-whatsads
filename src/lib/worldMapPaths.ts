// Equirectangular projection helpers & accurate geographic continent outlines (viewBox 0 0 1000 500)

export type MapRegionFocus = 'world' | 'africa' | 'europe' | 'americas' | 'asia';

export const MAP_REGION_VIEWBOXES: Record<MapRegionFocus, { label: string; viewBox: string }> = {
  world: { label: 'Monde', viewBox: '0 10 1000 470' },
  africa: { label: 'Afrique', viewBox: '410 140 245 245' },
  europe: { label: 'Europe', viewBox: '440 45 220 135' },
  americas: { label: 'Amériques', viewBox: '110 60 320 385' },
  asia: { label: 'Asie & Océanie', viewBox: '615 55 370 360' },
};

export function latLngToSvgXY(lat: number, lng: number): { x: number; y: number } {
  const x = ((lng + 180) / 360) * 1000;
  const y = ((90 - lat) / 180) * 500;
  return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
}

function coordsToSvgPath(coords: Array<[number, number]>): string {
  return (
    coords
      .map(([lat, lng], i) => {
        const { x, y } = latLngToSvgXY(lat, lng);
        return `${i === 0 ? 'M' : 'L'}${x},${y}`;
      })
      .join(' ') + ' Z'
  );
}

// Simplified accurate geographic outlines [lat, lng] in degrees
const NORTH_AMERICA: Array<[number, number]> = [
  [70, -162], [71, -156], [70, -135], [69, -115], [73, -95], [68, -82], [62, -75],
  [58, -64], [52, -55], [46, -60], [43, -66], [41, -70], [39, -74], [35, -75],
  [30, -81], [25, -80], [25, -82], [29, -85], [29, -90], [26, -97], [21, -97],
  [21, -87], [18, -88], [15, -84], [11, -83], [8, -78], [8, -82], [11, -86],
  [14, -92], [16, -98], [19, -104], [24, -108], [31, -114], [23, -110], [32, -117],
  [38, -123], [46, -124], [49, -125], [56, -134], [60, -148], [55, -162], [61, -165],
  [66, -166],
];

const GREENLAND: Array<[number, number]> = [
  [82, -32], [78, -19], [70, -22], [60, -44], [65, -53], [73, -56], [78, -70], [82, -50],
];

const SOUTH_AMERICA: Array<[number, number]> = [
  [11, -75], [12, -71], [10, -62], [6, -54], [2, -50], [-1, -46], [-5, -35],
  [-13, -38], [-22, -41], [-26, -48], [-34, -53], [-39, -62], [-46, -66],
  [-52, -68], [-55, -67], [-54, -73], [-45, -75], [-36, -73], [-24, -71],
  [-18, -71], [-12, -77], [-5, -81], [2, -78], [8, -77],
];

const EUROPE: Array<[number, number]> = [
  [36, -9], [37, -5], [38, 0], [42, 3], [43, 6], [44, 9], [40, 14], [38, 16],
  [41, 18], [45, 14], [43, 17], [38, 22], [37, 24], [40, 26], [42, 28], [46, 31],
  [45, 36], [47, 39], [55, 38], [60, 30], [60, 22], [65, 22], [70, 20], [71, 28],
  [69, 36], [66, 44], [68, 56], [62, 58], [53, 52], [46, 48], [44, 42],
  [54, 18], [54, 12], [57, 10], [54, 8], [53, 5], [51, 2], [49, -4], [46, -1], [43, -9],
];

const UK_IRELAND: Array<[number, number]> = [
  [50, -5], [51, 1], [54, 0], [58, -3], [58, -6], [54, -5], [52, -5],
];

const AFRICA: Array<[number, number]> = [
  [35.8, -5.8], [36.8, 3.0], [37.2, 10.2], [33.0, 12.0], [31.2, 16.0], [32.8, 22.0],
  [31.5, 32.3], [27.0, 34.0], [20.0, 37.2], [15.0, 40.0], [11.8, 43.3], [11.9, 51.3],
  [5.0, 48.5], [1.0, 44.0], [-4.0, 39.7], [-10.5, 40.5], [-16.0, 40.2], [-24.0, 35.4],
  [-30.0, 31.0], [-34.0, 25.0], [-34.8, 20.0], [-33.0, 17.9], [-26.0, 14.9],
  [-17.0, 11.7], [-10.0, 13.3], [-4.5, 11.8], [1.0, 9.4], [4.0, 9.5], [6.4, 3.4],
  [6.3, 2.4], [6.1, 1.2], [5.5, -0.2], [5.3, -4.0], [4.4, -7.7], [7.0, -11.6],
  [9.6, -13.7], [12.0, -16.5], [14.7, -17.5], [18.0, -16.0], [23.0, -16.2],
  [28.0, -13.0], [32.5, -9.2],
];

const MADAGASCAR: Array<[number, number]> = [
  [-12, 49], [-16, 50], [-24, 47], [-25, 44], [-18, 44], [-14, 47],
];

const ASIA: Array<[number, number]> = [
  [41, 27], [42, 35], [41, 41], [43, 47], [47, 52], [55, 60], [66, 66], [72, 82],
  [76, 104], [73, 128], [70, 155], [67, 178], [60, 166], [53, 158], [54, 140],
  [45, 136], [38, 128], [35, 129], [39, 122], [35, 120], [30, 122], [23, 117],
  [21, 108], [16, 108], [10, 107], [9, 105], [13, 101], [6, 103], [2, 104],
  [8, 98], [16, 97], [22, 91], [20, 86], [13, 80], [8, 77], [15, 74], [22, 69],
  [25, 66], [25, 57], [29, 49], [25, 51], [22, 59], [16, 53], [13, 45], [15, 43],
  [24, 38], [31, 34], [36, 36], [37, 27],
];

const JAPAN: Array<[number, number]> = [
  [44, 144], [41, 141], [36, 140], [34, 135], [32, 130], [35, 133], [39, 140],
];

const INDONESIA: Array<[number, number]> = [
  [5, 95], [-1, 104], [-6, 106], [-8, 114], [-8, 120], [-6, 115], [-2, 112], [2, 108],
];

const AUSTRALIA: Array<[number, number]> = [
  [-12, 131], [-12, 136], [-15, 141], [-11, 142], [-19, 147], [-26, 153], [-34, 151],
  [-38, 147], [-37, 140], [-34, 135], [-32, 128], [-34, 120], [-34, 115], [-27, 114],
  [-21, 116], [-17, 122],
];

const NEW_ZEALAND: Array<[number, number]> = [
  [-35, 173], [-38, 178], [-44, 172], [-46, 168], [-42, 171],
];

export const WORLD_LANDMASS_PATHS = [
  { id: 'na', name: 'Amérique du Nord', d: coordsToSvgPath(NORTH_AMERICA) },
  { id: 'gl', name: 'Groenland', d: coordsToSvgPath(GREENLAND) },
  { id: 'sa', name: 'Amérique du Sud', d: coordsToSvgPath(SOUTH_AMERICA) },
  { id: 'eu', name: 'Europe', d: coordsToSvgPath(EUROPE) },
  { id: 'uk', name: 'Îles Britanniques', d: coordsToSvgPath(UK_IRELAND) },
  { id: 'af', name: 'Afrique', d: coordsToSvgPath(AFRICA) },
  { id: 'mg', name: 'Madagascar', d: coordsToSvgPath(MADAGASCAR) },
  { id: 'as', name: 'Asie', d: coordsToSvgPath(ASIA) },
  { id: 'jp', name: 'Japon', d: coordsToSvgPath(JAPAN) },
  { id: 'id', name: 'Indonésie', d: coordsToSvgPath(INDONESIA) },
  { id: 'au', name: 'Australie', d: coordsToSvgPath(AUSTRALIA) },
  { id: 'nz', name: 'Nouvelle-Zélande', d: coordsToSvgPath(NEW_ZEALAND) },
];
