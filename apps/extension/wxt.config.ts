import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Archiver',
    description: 'Save images and links to your Archiver board.',
    permissions: ['storage', 'contextMenus', 'alarms'],
    optional_host_permissions: ['<all_urls>'],
    action: { default_title: 'Archiver', default_popup: 'popup.html' },
    host_permissions: [],
  },
});
