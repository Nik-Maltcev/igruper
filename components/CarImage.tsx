import React, { useEffect, useState } from 'react';
import { Car } from '../types';
import {
  CarArtMode,
  getCarArtMode,
  getCarHueRotate,
  getRetroCarImagePath,
  subscribeCarArtMode,
} from '../services/carArt';

interface CarImageProps {
  car: Car;
  className?: string;
}

const CarImage: React.FC<CarImageProps> = ({ car, className = 'w-full h-full object-cover' }) => {
  const [mode, setMode] = useState<CarArtMode>(() => getCarArtMode());

  useEffect(() => subscribeCarArtMode(setMode), []);

  const isRetro = mode === 'retro';
  const src = isRetro ? getRetroCarImagePath(car) : car.image;
  const hue = isRetro ? getCarHueRotate(car) : 0;

  return (
    <img
      src={src}
      alt={car.name}
      className={className}
      style={
        isRetro
          ? {
              imageRendering: 'pixelated',
              filter: hue !== 0 ? `hue-rotate(${hue}deg) saturate(1.08)` : undefined,
            }
          : undefined
      }
      onError={(e) => {
        const img = e.currentTarget;
        img.onerror = null;
        img.src = `https://placehold.co/400x200/111/555?text=${encodeURIComponent(car.name.substring(0, 12))}`;
      }}
    />
  );
};

export default CarImage;
