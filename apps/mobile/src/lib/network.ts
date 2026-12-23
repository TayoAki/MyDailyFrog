import NetInfo from '@react-native-community/netinfo';

/** Whether there is a connection that costs nothing extra, for things that nobody has asked for yet. */
export async function freeConnection(): Promise<boolean> {
  const { isConnected, details } = await NetInfo.fetch();
  return isConnected === true && !details?.isConnectionExpensive;
}
