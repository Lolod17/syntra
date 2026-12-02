/**
 * Offline manifest check against the JSON schema bundled with @forge/cli.
 * `forge lint` needs a logged-in CLI; this runs anywhere (CI included).
 */
const fs = require('fs');
const path = require('path');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const YAML = require('yaml');

const root = path.resolve(__dirname, '..');
const schema = require(path.join(root, 'node_modules/@forge/manifest/out/schema/manifest-schema.json'));
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);
const manifest = YAML.parse(fs.readFileSync(path.join(root, 'manifest.yml'), 'utf8'));

if (!validate(manifest)) {
  for (const e of validate.errors) console.error(`✗ ${e.instancePath || '/'} ${e.message}`);
  process.exit(1);
}
const resource = manifest.resources.find((r) => r.key === 'dashboard');
if (!fs.existsSync(path.join(root, resource.path, 'index.html'))) {
  console.error(`✗ ${resource.path}/index.html is missing. Run npm run build:ui first.`);
  process.exit(1);
}
console.log('✓ manifest.yml matches the Forge schema and the dashboard build is present');
