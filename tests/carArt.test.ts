import { describe, it, expect } from 'vitest';
import { AVAILABLE_CARS } from '../constants';
import {
  ARCHETYPE_VARIANTS,
  getCarArchetype,
  getRetroCarImagePath,
  getUniqueRetroCarImagePath,
  getCarHueRotate,
  getCarArtMode,
  setCarArtMode,
  subscribeCarArtMode,
} from '../services/carArt';

describe('carArt archetype & mode', () => {
  it('maps every car in AVAILABLE_CARS to a valid retro archetype variant path', () => {
    const valid = new Set(
      Object.values(ARCHETYPE_VARIANTS).flat().map((name) => `/retro_cars/${name}.jpg`),
    );

    const used = new Set<string>();
    for (const car of AVAILABLE_CARS) {
      const p = getRetroCarImagePath(car);
      expect(valid.has(p)).toBe(true);
      used.add(p);
    }
    // All 22 archetype variants should be used across the catalog
    expect(used.size).toBe(valid.size);
  });

  it('classifies key archetypes accurately', () => {
    const baseStats = { power: 150, torque: 200, topSpeed: 190, acceleration: 9, handling: 50, offroad: 30 };
    expect(getCarArchetype({ tags: ['автоспорт'], year: 1974, stats: baseStats })).toBe('motorsport_classic');
    expect(getCarArchetype({ tags: ['автоспорт'], year: 2016, stats: baseStats })).toBe('motorsport_modern');
    expect(getCarArchetype({ tags: ['внедорожник'], year: 1970, stats: baseStats })).toBe('offroad_classic');
    expect(getCarArchetype({ tags: ['внедорожник'], year: 2018, stats: baseStats })).toBe('offroad_modern');
    expect(getCarArchetype({ tags: ['muscle car', 'купе'], year: 1968, stats: baseStats })).toBe('muscle');
    expect(getCarArchetype({ tags: ['купе'], carClass: 'S', year: 2016, stats: { ...baseStats, power: 800 } })).toBe('supercar');
    expect(getCarArchetype({ tags: ['hot hatch'], year: 2012, stats: baseStats })).toBe('hot_hatch');
    expect(getCarArchetype({ tags: ['хэтчбек'], year: 1978, stats: baseStats })).toBe('hatch_classic');
    expect(getCarArchetype({ tags: ['седан'], year: 1972, stats: baseStats })).toBe('sedan_classic');
    expect(getCarArchetype({ tags: ['комфорт'], year: 2008, stats: baseStats })).toBe('sedan_modern');
    expect(getCarArchetype({ tags: ['купе'], year: 1964, stats: baseStats })).toBe('coupe_classic');
    expect(getCarArchetype({ tags: ['купе'], year: 1986, stats: baseStats })).toBe('coupe_80s90s');
    expect(getCarArchetype({ tags: ['купе'], year: 2014, stats: baseStats })).toBe('coupe_modern');
  });

  it('builds unique retro card path preferring originalId over instance id', () => {
    expect(getUniqueRetroCarImagePath({ id: 'starter-123', originalId: 'renault_4' })).toBe(
      '/retro_cars_unique/renault_4.jpg',
    );
    expect(getUniqueRetroCarImagePath({ id: 'ford_capri' })).toBe('/retro_cars_unique/ford_capri.jpg');
  });

  it('produces deterministic hue rotation per car and notifies mode subscribers', () => {
    const h1 = getCarHueRotate({ id: 'a', originalId: 'porsche_911', name: 'Porsche 911' });
    const h2 = getCarHueRotate({ id: 'b', originalId: 'porsche_911', name: 'Porsche 911' });
    expect(h1).toBe(h2);

    const seen: string[] = [];
    expect(getCarArtMode()).toBe('synth');
    const unsub = subscribeCarArtMode((m) => seen.push(m));
    setCarArtMode('photo');
    expect(getCarArtMode()).toBe('photo');
    setCarArtMode('synth');
    expect(getCarArtMode()).toBe('synth');
    unsub();
    expect(seen).toEqual(['photo', 'synth']);
  });
});
