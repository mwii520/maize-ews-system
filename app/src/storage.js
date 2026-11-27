/*
 * storage.js - tiny key/value store used for the session and the
 * server address.
 * ================================================================
 * On iOS and Android the values go in the keychain through
 * expo-secure-store; on web they fall back to localStorage. Both
 * are wrapped so a failure (for example a simulator with no
 * keychain) degrades to "not signed in" instead of crashing.
 */

import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const memory = new Map();

export async function getItem(key) {
  try {
    if (Platform.OS === 'web') {
      return typeof localStorage === 'undefined' ? null
        : localStorage.getItem(key);
    }
    return await SecureStore.getItemAsync(key);
  } catch (e) {
    return memory.has(key) ? memory.get(key) : null;
  }
}

export async function setItem(key, value) {
  memory.set(key, value);
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch (e) {
    // Kept in memory for this run; sign-in still works.
  }
}

export async function removeItem(key) {
  memory.delete(key);
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch (e) {
    // Nothing to clean up if the keychain is unavailable.
  }
}

export async function getJSON(key) {
  const raw = await getItem(key);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

export async function setJSON(key, value) {
  await setItem(key, JSON.stringify(value));
}
