import { setRandomSource } from '@frog/core';
import { getRandomValues } from 'expo-crypto';

// Ids double as keys to files, so they need secure random numbers on every platform.
setRandomSource((bytes) => getRandomValues(bytes));
