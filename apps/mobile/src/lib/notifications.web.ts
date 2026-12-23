import { showNews } from './open';

/** Browsers show news while the app is open. The server sends an email for the rest. */
export const allowNotifications = async (): Promise<boolean> => true;
export const startNotifications = showNews;
