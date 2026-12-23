import * as SecureStore from 'expo-secure-store';

/** Sign-in tokens live in the keychain on phones. */
export const getSecret = (key: string): Promise<string | null> => SecureStore.getItemAsync(key).catch(() => null);
export const setSecret = (key: string, value: string | null): Promise<void> => (value === null ? SecureStore.deleteItemAsync(key) : SecureStore.setItemAsync(key, value));
