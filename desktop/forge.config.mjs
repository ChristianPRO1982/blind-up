import { join } from 'node:path';
import checksums from 'electron/checksums.json' with { type: 'json' };

const assets = join(import.meta.dirname, 'assets');
const linux = join(import.meta.dirname, 'packaging', 'linux');
const appArmorScript = join(linux, 'apparmor-maintainer.sh');

export default {
  packagerConfig: {
    asar: true,
    appBundleId: 'fr.carthographie.blindup',
    executableName: 'blind-up-desktop',
    download: { checksums },
    icon: join(assets, 'blind-up'),
    extraResource: process.platform === 'linux' ? [join(linux, 'blind-up-desktop.apparmor')] : [],
    ignore: [
      /^\/(?:packaging|scripts|test)(?:\/|$)/,
      /^\/(?:forge\.config\.mjs|README\.md|\.gitignore)$/,
    ],
  },
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      platforms: ['win32'],
      config: {
        name: 'blind_up_desktop',
        setupIcon: join(assets, 'blind-up.ico'),
      },
    },
    {
      name: '@electron-forge/maker-deb',
      platforms: ['linux'],
      config: {
        options: {
          name: 'blind-up-desktop',
          bin: 'blind-up-desktop',
          productName: 'BLIND UP (prototype Electron)',
          icon: join(assets, 'blind-up.png'),
          categories: ['Game'],
          scripts: { postinst: appArmorScript, prerm: appArmorScript },
        },
      },
    },
    {
      name: '@electron-forge/maker-dmg',
      platforms: ['darwin'],
      config: { icon: join(assets, 'blind-up.icns') },
    },
  ],
};
