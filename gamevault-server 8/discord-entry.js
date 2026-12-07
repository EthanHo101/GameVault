// Lets GameVault run as a Discord Activity. Bundled into public/vendor/discord-sdk.js when the server is built.
// Outside Discord (normal website) it does nothing.
import { DiscordSDK } from '@discord/embedded-app-sdk';

const CLIENT_ID = '1578534311097794712';   // GameVault Assistant's application ID (public, not a secret)
if (new URLSearchParams(location.search).has('frame_id')) {
  const sdk = new DiscordSDK(CLIENT_ID);
  window.discordSdk = sdk;
  document.documentElement.classList.add('in-discord');
  sdk.ready().then(() => console.log('GameVault: connected to Discord')).catch(e => console.warn('Discord SDK:', e));
}
