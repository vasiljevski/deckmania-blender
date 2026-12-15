import os
import re
import json
import shutil
import zipfile
import tempfile

PLUGIN_UUID = "com.deckmania.blender"
PRECONFIGURED_NAME = "DeckMania Blender"

TOKEN_TO_MODEL = {
    "mini": "20GAI9901",
    "xl": "20GAT9902",
    "mobile": "VSD2/WiFi",
    "pedal": "20GBF9901",
    "plus": "20GBD9901",
    "neo": "20GBJ9901",
    "virtual": "UI Stream Deck",
}


def detect_model_from_name(name: str, fallback_file_name: str) -> str | None:
    """Splits name (and fallback file name) by space, underscore, or hyphen
    (case-insensitive) and returns the matching Stream Deck model code if found.
    """
    candidates = [name, fallback_file_name]
    for source in candidates:
        if not source:
            continue
        tokens = {
            part.lower()
            for part in re.split(r"[\s_\-]+", source.strip())
            if part
        }
        for token, model_code in TOKEN_TO_MODEL.items():
            if token in tokens:
                return model_code
    return None


def extract_stream_deck_profile(archive_path: str, extract_folder: str) -> bool:
    try:
        os.makedirs(extract_folder, exist_ok=True)
        shutil.unpack_archive(archive_path, extract_folder, "zip")
        return True
    except shutil.ReadError:
        print(f"Error: '{archive_path}' is not a valid archive.")
        return False
    except Exception as e:
        print(f"Error extracting '{archive_path}': {e}")
        return False


def find_main_manifest(extract_folder: str) -> str | None:
    """Finds the top-level profile manifest.json (shallowest path first)."""
    candidates: list[tuple[int, str]] = []
    for root, _, files in os.walk(extract_folder):
        for f in files:
            if f.lower() == "manifest.json":
                full_path = os.path.join(root, f)
                rel_depth = len(os.path.relpath(full_path, extract_folder).split(os.sep))
                candidates.append((rel_depth, full_path))

    if not candidates:
        return None

    candidates.sort(key=lambda item: (item[0], item[1]))
    return candidates[0][1]


def modify_manifest_json(manifest_path: str, file_name_no_ext: str) -> bool:
    try:
        with open(manifest_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)

        clean_name = file_name_no_ext.replace("_", " ").strip()
        if not manifest.get("Name"):
            manifest["Name"] = clean_name

        profile_name = str(manifest.get("Name") or clean_name)
        detected_model = detect_model_from_name(profile_name, file_name_no_ext)

        device_block = manifest.get("Device")
        if not isinstance(device_block, dict):
            device_block = {}
        if detected_model:
            device_block["Model"] = detected_model
        manifest["Device"] = device_block

        manifest["InstalledByPluginUUID"] = PLUGIN_UUID
        manifest["PreconfiguredName"] = PRECONFIGURED_NAME

        if not manifest.get("Version"):
            manifest["Version"] = "3.0"

        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=4, ensure_ascii=False)

        model = manifest.get("Device", {}).get("Model", "Unknown")
        pages = len(manifest.get("Pages", {}).get("Pages", []))
        print(
            f"Updated manifest -> Name='{manifest['Name']}', Model='{model}', "
            f"Pages={pages}, InstalledByPluginUUID='{PLUGIN_UUID}', "
            f"PreconfiguredName='{PRECONFIGURED_NAME}'"
        )
        return True
    except Exception as e:
        print(f"Error modifying manifest.json at '{manifest_path}': {e}")
        return False


def compress_folder_to_zip(folder_path: str, output_zip_path: str) -> bool:
    try:
        with zipfile.ZipFile(output_zip_path, "w", zipfile.ZIP_DEFLATED) as zipf:
            for root, _, files in os.walk(folder_path):
                for file in files:
                    full_path = os.path.join(root, file)
                    rel_path = os.path.relpath(full_path, folder_path)
                    zipf.write(full_path, rel_path)
        return True
    except Exception as e:
        print(f"Error archiving folder '{folder_path}': {e}")
        return False


def process_file(file_path: str, file_name: str) -> None:
    script_dir = os.path.dirname(os.path.abspath(__file__))
    file_name_no_ext = os.path.splitext(file_name)[0]

    with tempfile.TemporaryDirectory(prefix="dm_profile_") as tmp_dir:
        extract_folder = os.path.join(tmp_dir, "extracted")
        if not extract_stream_deck_profile(file_path, extract_folder):
            return

        manifest_path = find_main_manifest(extract_folder)
        if not manifest_path or not os.path.isfile(manifest_path):
            print(f"Error: manifest.json was not found inside '{file_name}'.")
            return

        if not modify_manifest_json(manifest_path, file_name_no_ext):
            return

        temp_zip_path = os.path.join(tmp_dir, "repacked.streamDeckProfile")
        if not compress_folder_to_zip(extract_folder, temp_zip_path):
            return

        staged_out_path = os.path.join(script_dir, f".{file_name_no_ext}.tmp")
        shutil.copy2(temp_zip_path, staged_out_path)
        os.replace(staged_out_path, file_path)
        print(f"Updated '{file_name}'.\n")


def main() -> None:
    script_dir = os.path.dirname(os.path.abspath(__file__))
    files_found = False

    for file_name in sorted(os.listdir(script_dir)):
        if file_name.endswith(".streamDeckProfile") and not file_name.endswith("_orig.streamDeckProfile"):
            file_path = os.path.join(script_dir, file_name)
            if os.path.isfile(file_path):
                files_found = True
                user_response = input(f"Do you want to prepare '{file_name}' for DeckMania sharing? (Y/N): ")
                if user_response.strip().lower() in ("y", "yes"):
                    print(f"Processing '{file_name}'...")
                    process_file(file_path, file_name)
                else:
                    print(f"Skipping '{file_name}'.")

    if not files_found:
        print("No .streamDeckProfile files found in the current directory.")


if __name__ == "__main__":
    main()
