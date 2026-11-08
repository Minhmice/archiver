import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Design Vault Saver',
    description: 'Save images and links to Design Vault.',
    permissions: ['storage', 'contextMenus', 'alarms'],
    optional_host_permissions: ['<all_urls>'],
    action: { default_title: 'Design Vault', default_popup: 'popup.html' },
    host_permissions: [],
  },
});
