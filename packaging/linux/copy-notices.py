import shutil
import sys
from importlib.metadata import distributions
from pathlib import Path

for distribution in distributions():
    for file in distribution.files or ():
        if ".dist-info/" not in file.as_posix():
            continue
        if "licenses" in file.parts or file.name.lower().startswith(
            ("license", "copying", "notice")
        ):
            target = Path(sys.argv[1]) / distribution.name / Path(*file.parts[1:])
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(file.locate(), target)
