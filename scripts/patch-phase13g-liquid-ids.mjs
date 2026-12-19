import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const formPath = path.join(root, "extensions/registration-form/snippets/approvefy-storefront-form.liquid");
const fieldsPath = path.join(
  root,
  "extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid",
);

let form = fs.readFileSync(formPath, "utf8");
form = form.replace(
  `  assign form_id_attr = 'custom-registration-form'
  assign snap_script_id = 'approvefy-storefront-snapshot'
  if block_id != blank
    assign snap_script_id = 'approvefy-storefront-snapshot-' | append: block_id
  endif`,
  `  assign form_id_attr = 'custom-registration-form'
  assign container_id_attr = 'custom-registration-container'
  assign submit_id_attr = 'custom-submit-btn'
  assign message_id_attr = 'custom-message'
  assign hp_id_attr = 'afy_hp_extra'
  assign field_id_prefix = 'approvefy-field'
  assign snap_script_id = 'approvefy-storefront-snapshot'
  if block_id != blank
    assign block_id_safe = block_id | replace: '/', '-' | replace: ' ', '-'
    assign form_id_attr = 'custom-registration-form-' | append: block_id_safe
    assign container_id_attr = 'custom-registration-container-' | append: block_id_safe
    assign submit_id_attr = 'custom-submit-btn-' | append: block_id_safe
    assign message_id_attr = 'custom-message-' | append: block_id_safe
    assign hp_id_attr = 'afy_hp_extra-' | append: block_id_safe
    assign field_id_prefix = 'approvefy-field-' | append: block_id_safe
    assign snap_script_id = 'approvefy-storefront-snapshot-' | append: block_id_safe
  endif`,
);

form = form.replace(
  `id="custom-registration-container"
    class="approvefy-registration ap-w-full"
    data-approvefy-liquid-rendered="1"`,
  `id="{{ container_id_attr | escape }}"
    class="approvefy-registration ap-w-full"
    data-approvefy-registration-root
    data-approvefy-liquid-rendered="1"`,
);

form = form.replace(
  `id="custom-registration-form"
      class="custom-registration-form-el approvefy-liquid-form"`,
  `id="{{ form_id_attr | escape }}"
      class="custom-registration-form-el approvefy-liquid-form"`,
);

form = form.replace(
  `<label for="afy_hp_extra">Company website</label>
        <input
          type="text"
          id="afy_hp_extra"
          name="afy_hp_extra"`,
  `<label for="{{ hp_id_attr | escape }}">Company website</label>
        <input
          type="text"
          id="{{ hp_id_attr | escape }}"
          name="afy_hp_extra"`,
);

form = form.replace(
  `{% render 'approvefy-storefront-form-fields', snap_fields: snap_fields, pack: pack, form_id_attr: form_id_attr, shop: shop %}`,
  `{% render 'approvefy-storefront-form-fields', snap_fields: snap_fields, pack: pack, form_id_attr: form_id_attr, field_id_prefix: field_id_prefix, shop: shop %}`,
);

form = form.replace(
  `id="custom-submit-btn" data-approvefy-submit disabled aria-disabled="true">
        <span id="btn-text">{{ submit_text | escape }}</span>
        <span id="btn-loading" class="custom-btn-loading" style="display:none;">`,
  `id="{{ submit_id_attr | escape }}" data-approvefy-submit disabled aria-disabled="true">
        <span class="approvefy-btn-text" id="btn-text">{{ submit_text | escape }}</span>
        <span class="approvefy-btn-loading custom-btn-loading" id="btn-loading" style="display:none;">`,
);

form = form.replace(
  `<div class="custom-message approvefy-form-footer-message" id="custom-message"></div>`,
  `<div class="custom-message approvefy-form-footer-message" id="{{ message_id_attr | escape }}" data-approvefy-form-message role="status" aria-live="polite"></div>`,
);

fs.writeFileSync(formPath, form);
console.log("updated form liquid");

let fields = fs.readFileSync(fieldsPath, "utf8");
if (!fields.includes("field_id_prefix")) {
  // Ensure default when not passed
  if (!fields.includes("assign field_id_prefix")) {
    fields =
      `{% comment %} Phase 13G: unique field ids when field_id_prefix is provided by parent. {% endcomment %}\n` +
      `{% liquid\n  if field_id_prefix == blank\n    assign field_id_prefix = 'approvefy-field'\n  endif\n%}\n` +
      fields;
  }
  fields = fields.replaceAll(
    'for="approvefy-field-{{ forloop.index0 }}"',
    'for="{{ field_id_prefix }}-{{ forloop.index0 }}"',
  );
  fields = fields.replaceAll(
    'id="approvefy-field-{{ forloop.index0 }}"',
    'id="{{ field_id_prefix }}-{{ forloop.index0 }}"',
  );
  fields = fields.replaceAll(
    'id="custom-dd-{{ forloop.index0 }}"',
    'id="{{ field_id_prefix }}-dd-{{ forloop.index0 }}"',
  );
  fs.writeFileSync(fieldsPath, fields);
  console.log("updated fields liquid");
} else {
  console.log("fields liquid already has field_id_prefix");
}
