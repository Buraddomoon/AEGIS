import json
from collections import Counter
from pathlib import Path

import pytest
from aegis.catalog import ics
from aegis.catalog.document import bundled_document

DIRECTORY = Path("fixtures/attack")
RELEASE = "ee5737121054c77b5b2f31f7e1fead6886ae937405fd63f21090c80612dae8a8"


def test_official_ics_fixture_is_a_separate_release():
    document = ics.published(DIRECTORY, RELEASE)
    license_raw = (DIRECTORY / "LICENSE.txt").read_bytes()
    enterprise = bundled_document((DIRECTORY / "enterprise.json").read_bytes(), license_raw)
    assert document.version == "20.1"
    assert document.domain == "ics-attack"
    assert document.profile == "aegis-ics-catalog/1"
    assert document.source_commit == "f59b03ecf828579d5f9e93683ce25b7e2e5fd9d7"
    assert document.identity == RELEASE != enterprise.identity
    assert len(document.tactics) == 12
    assert Counter(t.lifecycle for t in document.techniques) == {
        "active": 104,
        "deprecated": 14,
        "revoked": 9,
    }
    assert "inhibit-response-function" in {t.slug for t in document.tactics}
    assert any(t.parent_id and t.lifecycle == "active" for t in document.techniques)
    assert all("None" not in t.platforms for t in document.techniques)
    assert all("description" not in t.model_dump() for t in document.techniques)
    with pytest.raises(KeyError):
        ics.published(DIRECTORY, enterprise.identity)


@pytest.mark.parametrize("field", ["domain", "profile", "source_sha256", "version", "tactics"])
def test_wrong_release_projection_fails_closed(tmp_path, field):
    data = json.loads((DIRECTORY / "ics-20.1.json").read_bytes())
    data[field] = [] if field == "tactics" else "enterprise-attack"
    (tmp_path / "ics-20.1.json").write_text(json.dumps(data), encoding="utf-8")
    (tmp_path / "ics-20.1.LICENSE.txt").write_bytes(
        (DIRECTORY / "ics-20.1.LICENSE.txt").read_bytes()
    )
    with pytest.raises(ValueError):
        ics.published(tmp_path, RELEASE)


@pytest.mark.parametrize("changed", ["title", "license"])
def test_well_formed_tampering_changes_release_or_license(tmp_path, changed):
    data = json.loads((DIRECTORY / "ics-20.1.json").read_bytes())
    license_raw = (DIRECTORY / "LICENSE.txt").read_bytes()
    if changed == "title":
        data["techniques"][0]["name"] = "Modified name"
    else:
        license_raw += b"\n"
    (tmp_path / "ics-20.1.json").write_text(json.dumps(data), encoding="utf-8")
    (tmp_path / "ics-20.1.LICENSE.txt").write_bytes(license_raw)
    with pytest.raises(ValueError, match="integrity mismatch"):
        ics.published(tmp_path, RELEASE)


def test_normalizer_rejects_unreviewed_and_cross_domain_source():
    with pytest.raises(ValueError, match="Unreviewed"):
        ics.normalize(
            (DIRECTORY / "synthetic-enterprise-test.json").read_bytes(),
            (DIRECTORY / "LICENSE.txt").read_bytes(),
            "20.1",
        )
    with pytest.raises(ValueError, match="Unreviewed"):
        ics.normalize(b"{}", b"license", "20.2")
