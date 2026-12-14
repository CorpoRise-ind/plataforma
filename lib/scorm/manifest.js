/**
 * Lectura de imsmanifest.xml (SCORM 1.2 y 2004) en el navegador.
 * Obtiene versión, título, punto de entrada (href + xml:base + parameters)
 * y masteryscore. Es tolerante con prefijos de namespace (adlcp:, imscp:, ...).
 */

const XML_NS = 'http://www.w3.org/XML/1998/namespace';

const byLocalName = (root, name) =>
  root ? Array.from(root.getElementsByTagNameNS('*', name)) : [];

const directChild = (el, name) =>
  el ? Array.from(el.children).find((c) => c.localName === name) : undefined;

/** Atributo por nombre local, sin importar el prefijo (adlcp:scormtype, ...) */
function attr(el, localName) {
  if (!el) return null;
  const lower = localName.toLowerCase();
  for (const a of Array.from(el.attributes)) {
    if (a.localName.toLowerCase() === lower) return a.value;
  }
  return null;
}

const xmlBase = (el) => (el ? el.getAttributeNS(XML_NS, 'base') || el.getAttribute('xml:base') || '' : '');

function joinPath(...parts) {
  const joined = parts.filter(Boolean).join('/').replace(/\/{2,}/g, '/');
  const out = [];
  for (const seg of joined.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return out.join('/');
}

function appendParameters(href, parameters) {
  if (!parameters) return href;
  const p = parameters.trim();
  if (p.startsWith('#')) return href.includes('#') ? href : href + p;
  const q = p.replace(/^[?&]/, '');
  return href.includes('?') ? `${href}&${q}` : `${href}?${q}`;
}

export function detectVersion(doc, xmlText) {
  const schemaVersion = byLocalName(doc, 'schemaversion')[0]?.textContent?.trim() || '';
  if (/2004|CAM\s*1\.3/i.test(schemaVersion)) return '2004';
  if (/1\.2/.test(schemaVersion)) return '1.2';
  if (/adlcp_v1p3|adlseq|adlnav|imsss/i.test(xmlText)) return '2004';
  return '1.2';
}

/**
 * @param {string} xmlText contenido de imsmanifest.xml
 * @returns {{version:'1.2'|'2004', title:string, entryPoint:string,
 *            masteryScore:number|null, schemaVersion:string}}
 */
export function parseManifest(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) {
    throw new Error('imsmanifest.xml no es un XML válido.');
  }
  const manifest = doc.documentElement;
  if (!manifest || manifest.localName !== 'manifest') {
    throw new Error('El archivo imsmanifest.xml no tiene un nodo <manifest>.');
  }

  const version = detectVersion(doc, xmlText);
  const schemaVersion = byLocalName(doc, 'schemaversion')[0]?.textContent?.trim() || '';

  const organizations = directChild(manifest, 'organizations') || byLocalName(manifest, 'organizations')[0];
  const orgs = byLocalName(organizations, 'organization');
  const defaultId = organizations?.getAttribute('default');
  const org = orgs.find((o) => o.getAttribute('identifier') === defaultId) || orgs[0];

  const title = (directChild(org, 'title')?.textContent || '').trim();

  const resourcesEl = directChild(manifest, 'resources') || byLocalName(manifest, 'resources')[0];
  const resources = byLocalName(resourcesEl, 'resource');

  const item = byLocalName(org, 'item').find((i) => i.getAttribute('identifierref'));
  let resource = item
    ? resources.find((r) => r.getAttribute('identifier') === item.getAttribute('identifierref'))
    : null;
  if (!resource) {
    resource =
      resources.find((r) => r.getAttribute('href') && /sco/i.test(attr(r, 'scormtype') || '')) ||
      resources.find((r) => r.getAttribute('href'));
  }
  if (!resource || !resource.getAttribute('href')) {
    throw new Error('No se encontró un recurso lanzable (SCO) en imsmanifest.xml.');
  }

  const href = resource.getAttribute('href').trim();
  const [pathPart, ...rest] = href.split(/(?=[?#])/);
  const basePath = joinPath(xmlBase(manifest), xmlBase(resourcesEl), xmlBase(resource), pathPart);
  const entryPoint = appendParameters(basePath + rest.join(''), item?.getAttribute('parameters') || '');

  const masteryText = item ? directChild(item, 'masteryscore')?.textContent?.trim() : '';
  const masteryScore = masteryText && !Number.isNaN(Number(masteryText)) ? Number(masteryText) : null;

  return { version, title, entryPoint, masteryScore, schemaVersion };
}
