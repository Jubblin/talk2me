import { randomUUID } from 'expo-crypto';

export type IdFactory = () => string;
export type Clock = () => number;

export const newId: IdFactory = () => randomUUID();
export const now: Clock = () => Date.now();
