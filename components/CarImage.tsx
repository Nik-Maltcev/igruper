import React, { useEffect, useState } from 'react';
import { Car } from '../types';
import {
  CarArtMode,
  getCarArtMode,
  getRetroCarImagePath,
  getSynthRetroCarImagePath,
  getUniqueRetroCarImagePath,
  subscribeCarArtMode,
} from '../services/carArt';

interface CarImageProps {
  car: Car;
  className?: string;
}

const CarImage: React.FC<CarImageProps> = ({ car, className = 'w-full h-full object-cover' }) => {
  const [mode, setMode] = useState<CarArtMode>(() => getCarArtMode());
  // Этапы отката:
  // mode === 'retro': 0 = /retro_cars_unique/<id>.jpg, 1 = /retro_cars/<archetype>.jpg, 2 = заглушка
  // mode === 'synth': 0 = /retro_cars_cf/<id>.jpg, 1 = /retro_cars_unique/<id>.jpg, 2 = архетип, 3 = заглушка
  const [stage, setStage] = useState<number>(0);

  useEffect(() => subscribeCarArtMode(setMode), []);
  useEffect(() => {
    setStage(0);
  }, [car.id, car.originalId, mode]);

  const synthSrc = getSynthRetroCarImagePath(car);
  const uniqueSrc = getUniqueRetroCarImagePath(car);
  const archetypeSrc = getRetroCarImagePath(car);
  const placeholderSrc = `https://placehold.co/400x200/111/555?text=${encodeURIComponent(car.name.substring(0, 12))}`;

  let src: string;
  let isArchetype = false;

  if (mode === 'photo') {
    src = stage === 0 && car.image ? car.image : placeholderSrc;
  } else if (mode === 'synth') {
    if (stage === 0 && synthSrc) {
      src = synthSrc;
    } else if (stage <= 1 && uniqueSrc) {
      src = uniqueSrc;
    } else if (stage <= 2) {
      src = archetypeSrc;
      isArchetype = true;
    } else {
      src = placeholderSrc;
    }
  } else {
    if (stage === 0 && uniqueSrc) {
      src = uniqueSrc;
    } else if (stage <= 1) {
      src = archetypeSrc;
      isArchetype = true;
    } else {
      src = placeholderSrc;
    }
  }

  return (
    <img
      src={src}
      alt={car.name}
      className={className}
      style={isArchetype ? { imageRendering: 'pixelated' } : undefined}
      onError={(e) => {
        if (mode === 'synth' && stage < 3) {
          setStage((s) => s + 1);
          return;
        }
        if (mode === 'retro' && stage < 2) {
          setStage((s) => s + 1);
          return;
        }
        if (mode === 'photo' && stage < 1) {
          setStage(1);
          return;
        }
        const img = e.currentTarget;
        img.onerror = null;
        img.src = placeholderSrc;
      }}
    />
  );
};

export default CarImage;
