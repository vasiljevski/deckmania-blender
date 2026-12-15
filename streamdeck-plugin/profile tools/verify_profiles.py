import os
import re
import sys
import json
import zipfile

PLUGIN_UUID = "com.deckmania.blender"
EXPECTED_PRECONFIGURED_NAME = "DeckMania Blender"

TOKEN_TO_MODEL = {
    "mini": "20GAI9901",
    "xl": "20GAT9902",
    "mobile": "VSD2/WiFi",
    "pedal": "20GBF9901",
    "plus": "20GBD9901",
    "neo": "20GBJ9901",
    "virtual": "UI Stream Deck",
}

KNOWN_MODELS = {
    "20GBA9901": "Stream Deck MK.2",
    "20GAA9902": "Stream Deck (15-key)",
    "20GAI9901": "Stream Deck Mini",
    "20GAT9901": "Stream Deck XL",
    "20GAT9902": "Stream Deck XL (v2)",
    "VSD2/WiFi": "Stream Deck Mobile",
    "20GBF9901": "Stream Deck Pedal",
    "20GBD9901": "Stream Deck +",
    "20GBJ9901": "Stream Deck Neo",
    "UI Stream Deck": "Virtual Stream Deck",
}


def detect_expected_model(name: str, file_name_no_ext: str) -> tuple[str | None, str | None]:
    """Splits name and file name by space, underscore, or hyphen (case-insensitive)
    and returns (matched_token, expected_model_code) if found.
    """
    for source in (name, file_name_no_ext):
        if not source:
            continue
        tokens = {
            part.lower()
            for part in re.split(r"[\s_\-]+", source.strip())
            if part
        }
        for token, model_code in TOKEN_TO_MODEL.items():
            if token in tokens:
                return token, model_code
    return None, None


def find_manifest_entry(namelist: list[str]) -> str | None:
    manifests = [
        name for name in namelist
        if name.lower().endswith("manifest.json")
    ]
    if not manifests:
        return None
    manifests.sort(key=lambda p: (len(p.split("/")), p))
    return manifests[0]


def verify_profile(profile_path: str) -> bool:
    base_name = os.path.basename(profile_path)
    file_name_no_ext = os.path.splitext(base_name)[0]
    print(f"=== Verifying: {base_name} ===")

    if not os.path.isfile(profile_path):
        print("  [FAIL] File does not exist.\n")
        return False

    if not zipfile.is_zipfile(profile_path):
        print("  [FAIL] Not a valid ZIP / .streamDeckProfile archive.\n")
        return False

    errors: list[str] = []
    warnings: list[str] = []

    with zipfile.ZipFile(profile_path, "r") as zf:
        namelist = zf.namelist()
        manifest_entry = find_manifest_entry(namelist)

        if not manifest_entry:
            print("  [FAIL] No manifest.json found inside archive.\n")
            return False

        try:
            manifest = json.loads(zf.read(manifest_entry).decode("utf-8"))
        except Exception as e:
            print(f"  [FAIL] Invalid JSON in '{manifest_entry}': {e}\n")
            return False

        pkg_entries = [n for n in namelist if n.lower().endswith("package.json")]
        package_data = None
        if pkg_entries:
            try:
                package_data = json.loads(zf.read(pkg_entries[0]).decode("utf-8"))
            except Exception:
                warnings.append("package.json exists but could not be parsed.")

    name = manifest.get("Name")
    installed_by = manifest.get("InstalledByPluginUUID")
    preconfigured = manifest.get("PreconfiguredName")
    device = manifest.get("Device") or {}
    model = device.get("Model", "Unknown")
    device_uuid = device.get("UUID", "None")
    pages = manifest.get("Pages", {}).get("Pages", [])
    version = manifest.get("Version", "Unknown")

    model_label = KNOWN_MODELS.get(model, "Custom / Unmapped Model")
    matched_token, expected_model = detect_expected_model(str(name or ""), file_name_no_ext)

    print(f"  Manifest path        : {manifest_entry}")
    print(f"  Profile Name         : {name}")
    print(f"  Format Version       : {version}")
    print(f"  Device Model         : {model} ({model_label})")
    print(f"  Device UUID          : {device_uuid}")
    print(f"  Pages Count          : {len(pages)}")
    print(f"  InstalledByPluginUUID: {installed_by}")
    print(f"  PreconfiguredName    : {preconfigured}")

    if not name or not isinstance(name, str):
        errors.append("Missing or invalid 'Name' in manifest.json.")

    if installed_by != PLUGIN_UUID:
        errors.append(
            f"'InstalledByPluginUUID' is '{installed_by}' (expected '{PLUGIN_UUID}'). Run convert_profiles.py."
        )

    if preconfigured != EXPECTED_PRECONFIGURED_NAME:
        errors.append(
            f"'PreconfiguredName' is '{preconfigured}' (expected '{EXPECTED_PRECONFIGURED_NAME}'). Run convert_profiles.py."
        )

    if not model or model == "Unknown":
        errors.append("Missing 'Device.Model' in manifest.json.")
    elif expected_model and model != expected_model:
        # Allow legacy XL code 20GAT9901 when token is 'xl'
        if not (matched_token == "xl" and model in ("20GAT9901", "20GAT9902")):
            errors.append(
                f"Name/file token '{matched_token}' expects Device.Model '{expected_model}', but found '{model}'. Run convert_profiles.py."
            )

    if not isinstance(pages, list) or len(pages) == 0:
        errors.append("Profile contains 0 pages in Pages.Pages.")

    if package_data:
        req_plugins = package_data.get("RequiredPlugins", [])
        if PLUGIN_UUID not in req_plugins:
            warnings.append(f"'{PLUGIN_UUID}' is not listed in package.json RequiredPlugins.")

    for w in warnings:
        print(f"  [WARN] {w}")
    for e in errors:
        print(f"  [FAIL] {e}")

    if not errors:
        print("  [OK] Profile is valid for DeckMania.\n")
        return True

    print("  [INVALID] Profile needs fixing.\n")
    return False


def discover_profiles_in_script_dir() -> list[str]:
    script_dir = os.path.dirname(os.path.abspath(__file__))
    found: list[str] = []
    for entry in sorted(os.listdir(script_dir)):
        if entry.endswith(".streamDeckProfile") and not entry.endswith("_orig.streamDeckProfile"):
            full_path = os.path.join(script_dir, entry)
            if os.path.isfile(full_path):
                found.append(full_path)
    return found


def main() -> None:
    targets = sys.argv[1:] if len(sys.argv) > 1 else discover_profiles_in_script_dir()

    if not targets:
        script_dir = os.path.dirname(os.path.abspath(__file__))
        print(f"No .streamDeckProfile files found in '{script_dir}'.")
        sys.exit(1)

    print(f"Found {len(targets)} profile(s) to verify.\n")
    valid_count = 0
    for target in targets:
        if verify_profile(target):
            valid_count += 1

    print(f"Summary: {valid_count}/{len(targets)} profile(s) passed verification.")
    sys.exit(0 if valid_count == len(targets) else 1)


if __name__ == "__main__":
    main()
