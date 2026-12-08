import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { translate } = require('./i18n.js');

const t = translate;

export const visibilityData = {
  hideFree: t('visibility.hideFree'),
  hideEac: t('visibility.hideEac'),
  hide: t('visibility.hide'),
  show: t('visibility.show'),
  hidden: t('visibility.hidden'),
  groupHidden: t('visibility.groupHidden'),
  saved: t('visibility.saved'),
};