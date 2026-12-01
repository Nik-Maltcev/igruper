import React, { useEffect, useState } from 'react';
import { Car } from '../types';
import {
  CarArtMode,
  getCarArtMode,
  getRetroCarImagePath,
  getUniqueRetroCarImagePath,
  subscribeCarArtMode,
} from '../services/carArt';

interface CarImageProps {
  car: Car;
  className?: string;
}

const CarImage: React.FC<CarImageProps> = ({ car, className = 'w-full h-full object-cover' }) => {
  const [mode, setMode] = useState<CarArtMode>(() => getCarArtMode());
  // 0 = уникальная ретро-карточка (/retro_cars_unique/<id>.jpg),
  // 1 = архетип (/retro_cars/<archetype>.jpg), 2 = заглушка
  const [retroStage, setRetroStage] = useState<0 | 1 | 2>(0);

  useEffect(() => subscribeCarArtMode(setMode), []);
  useEffect(() => {
    setRetroStage(0);
  }, [car.id, car.originalId, mode]);

  const isRetro = mode === 'retro';
  const uniqueSrc = getUniqueRetroCarImagePath(car);
  const archetypeSrc = getRetroCarImagePath(car);
  const placeholderSrc = `https://placehold.co/400x200/111/555?text=${encodeURIComponent(car.name.substring(0, 12))}`;

  let src: string;
  if (!isRetro) {
    src = car.image;
  } else if (retroStage === 0 && uniqueSrc) {
    src = uniqueSrc;
  } else if (retroStage <= 1) {
    src = archetypeSrc;
  } else {
    src = placeholderSrc;
  }

  return (
    <img
      src={src}
      alt={car.name}
      className={className}
      style={isRetro && retroStage === 1 ? { imageRendering: 'pixelated' } : undefined}
      onError={(e) => {
        if (isRetro) {
          if (retroStage === 0 && uniqueSrc) {
            setRetroStage(1);
            return;
          }
          if (retroStage <= 1) {
            setRetroStage(2);
            return;
          }
        }
        const img = e.currentTarget;
        img.onerror = null;
        img.src = placeholderSrc;
      }}
    />
  );
};

export default CarImage;
