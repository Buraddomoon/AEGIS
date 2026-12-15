"""Pinned STIX 2.1 taxonomy for ATT&CK for ICS."""

from hashlib import sha256
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator

from aegis.catalog.document import (
    BASE,
    COMMIT,
    HEX64,
    MAX_BUNDLE,
    MAX_LICENSE,
    MAX_NORMALIZED,
    TECHNIQUE,
    VERSION,
    StrictModel,
    boolean,
    parse_json,
    stix_id,
    timestamp,
)
from aegis.domain.validation import digest

DOMAIN = "ics-attack"
PROFILE = "aegis-ics-catalog/1"
VERSION_20_1 = "20.1"
COMMIT_20_1 = "f59b03ecf828579d5f9e93683ce25b7e2e5fd9d7"
SOURCE_20_1 = "3f6448369f9135ade84ff6437479441530d0b262f910dca991879a7146b524ff"
LICENSE_SHA256 = "738144f7fb054722a4ef9d3367c51710341dc12fc574c6ac3a41daaaecd8bf5e"
COLLECTION = "x-mitre-collection--90c00720-636b-4485-b342-8751d232bf09"
MATRIX = "x-mitre-matrix--575f48f4-8897-4468-897b-48bb364af6c7"
TECHNIQUE_URL = "https://attack.mitre.org/techniques/"
SOURCES = {VERSION_20_1: (COMMIT_20_1, SOURCE_20_1, LICENSE_SHA256)}

RELEASES = {
    "ee5737121054c77b5b2f31f7e1fead6886ae937405fd63f21090c80612dae8a8": VERSION_20_1,
}


class Tactic(StrictModel):
    id: str = Field(pattern=r"^TA[0-9]{4}$")
    slug: str = Field(pattern=r"^[a-z][a-z0-9-]{0,79}$")
    name: str = Field(min_length=1, max_length=240)


class Technique(StrictModel):
    id: str = Field(pattern="^" + TECHNIQUE + "$")
    stix_id: str
    name: str = Field(min_length=1, max_length=240)
    tactics: list[str] = Field(max_length=32)
    platforms: list[str] = Field(max_length=40)
    parent_id: str | None
    lifecycle: Literal["active", "revoked", "deprecated"]

    @model_validator(mode="after")
    def validate_technique(self):
        stix_id(self.stix_id, "attack-pattern")
        if self.parent_id is not None and (
            "." not in self.id or self.parent_id != self.id.split(".")[0]
        ):
            raise ValueError("Invalid ICS subtechnique parent")
        for values in (self.tactics, self.platforms):
            if len(set(values)) != len(values) or any(not v.strip() or len(v) > 80 for v in values):
                raise ValueError("Invalid ICS tactic or platform")
        return self


class Document(StrictModel):
    domain: Literal["ics-attack"]
    profile: Literal["aegis-ics-catalog/1"]
    version: str = Field(pattern="^" + VERSION + "$")
    source_commit: str = Field(pattern="^" + COMMIT + "$")
    source_sha256: str = Field(pattern="^" + HEX64 + "$")
    license_sha256: str = Field(pattern="^" + HEX64 + "$")
    collection_modified: str
    tactics: list[Tactic] = Field(min_length=1, max_length=32)
    techniques: list[Technique] = Field(min_length=1, max_length=10_000)

    @model_validator(mode="after")
    def identities(self):
        if SOURCES.get(self.version) != (
            self.source_commit,
            self.source_sha256,
            self.license_sha256,
        ):
            raise ValueError("Unreviewed ICS source or license")
        timestamp(self.collection_modified)
        tactics = {t.slug for t in self.tactics}
        if len(tactics) != len(self.tactics) or len({t.id for t in self.tactics}) != len(tactics):
            raise ValueError("Duplicate ICS tactic")
        techniques = {t.id: t for t in self.techniques}
        if list(techniques) != sorted(t.id for t in self.techniques) or len(
            {t.stix_id for t in self.techniques}
        ) != len(self.techniques):
            raise ValueError("Duplicate or unordered ICS technique")
        for technique in self.techniques:
            if not tactics.issuperset(technique.tactics):
                raise ValueError("Unknown ICS tactic")
            parent = techniques.get(technique.parent_id) if technique.parent_id else None
            if technique.parent_id and parent is None:
                raise ValueError("Unknown ICS subtechnique parent")
            if technique.lifecycle == "active" and (
                not technique.tactics
                or ("." in technique.id and (parent is None or parent.lifecycle != "active"))
            ):
                raise ValueError("Active ICS technique lacks tactic or active parent")
        return self

    @property
    def identity(self):
        return digest(self.model_dump(mode="json"))

    @property
    def source_url(self):
        return f"{BASE}{self.source_commit}/{DOMAIN}/{DOMAIN}-{self.version}.json"


def official_reference(item, source_names):
    matches = [ref for ref in item["external_references"] if ref["source_name"] in source_names]
    if len(matches) != 1:
        raise ValueError("Ambiguous official ICS reference")
    return matches[0]


def normalized_tactics(objects):
    matrix = objects[MATRIX]
    if matrix["type"] != "x-mitre-matrix" or matrix["x_mitre_domains"] != [DOMAIN]:
        raise ValueError("Wrong ICS matrix")
    tactics = []
    for key in matrix["tactic_refs"]:
        item = objects[stix_id(key, "x-mitre-tactic")]
        if item["type"] != "x-mitre-tactic" or item["x_mitre_domains"] != [DOMAIN]:
            raise ValueError("Wrong ICS tactic domain")
        ref = official_reference(item, {"mitre-attack"})
        tactics.append(
            Tactic(id=ref["external_id"], slug=item["x_mitre_shortname"], name=item["name"])
        )
    return tactics


def normalized_techniques(objects):
    patterns = {key: item for key, item in objects.items() if item["type"] == "attack-pattern"}
    refs, parents = {}, {}
    for key, item in patterns.items():
        if item["x_mitre_domains"] != [DOMAIN] or item["spec_version"] != "2.1":
            raise ValueError("Wrong ICS technique domain or STIX version")
        ref = official_reference(item, {"mitre-attack", "mitre-ics-attack"})
        identifier = ref["external_id"]
        if ref["url"].removesuffix("/") != TECHNIQUE_URL + identifier.replace(".", "/"):
            raise ValueError("Wrong official ICS technique URL")
        refs[key] = identifier
    for item in objects.values():
        if item["type"] != "relationship" or item.get("relationship_type") != "subtechnique-of":
            continue
        if boolean(item, "revoked") or boolean(item, "x_mitre_deprecated"):
            continue
        source, target = item["source_ref"], item["target_ref"]
        if source not in refs or target not in refs or source in parents:
            raise ValueError("Invalid ICS parent relationship")
        parents[source] = refs[target]
    techniques = []
    for key, item in patterns.items():
        identifier = refs[key]
        if boolean(item, "x_mitre_is_subtechnique") != ("." in identifier):
            raise ValueError("ICS subtechnique flag disagrees with reference")
        phases = item.get("kill_chain_phases", [])
        if any(p["kill_chain_name"] != "mitre-ics-attack" for p in phases):
            raise ValueError("Wrong ICS kill chain")
        revoked = boolean(item, "revoked")
        deprecated = boolean(item, "x_mitre_deprecated")
        techniques.append(
            Technique(
                id=identifier,
                stix_id=key,
                name=item["name"],
                tactics=[phase["phase_name"] for phase in phases],
                platforms=[p for p in item.get("x_mitre_platforms", []) if p != "None"],
                parent_id=parents.get(key),
                lifecycle="revoked" if revoked else "deprecated" if deprecated else "active",
            )
        )
    return sorted(techniques, key=lambda technique: technique.id)


def normalize(raw: bytes, license_raw: bytes, version: str) -> Document:
    if not 0 < len(raw) <= MAX_BUNDLE or not 0 < len(license_raw) <= MAX_LICENSE:
        raise ValueError("ICS bundle or license exceeds file limits")
    source = SOURCES.get(version)
    if source is None or (sha256(raw).hexdigest(), sha256(license_raw).hexdigest()) != source[1:]:
        raise ValueError("Unreviewed ICS bundle or license bytes")
    commit, source_hash, license_hash = source
    bundle = parse_json(raw, MAX_BUNDLE)
    if bundle["type"] != "bundle":
        raise ValueError("Wrong ICS bundle")
    objects = {item["id"]: item for item in bundle["objects"]}
    if len(objects) != len(bundle["objects"]):
        raise ValueError("Duplicate ICS STIX identity")
    collection = objects[COLLECTION]
    if (
        collection["type"] != "x-mitre-collection"
        or collection["name"] != "ICS ATT&CK"
        or collection["spec_version"] != "2.1"
        or collection["x_mitre_version"] != version
    ):
        raise ValueError("Wrong ICS collection or release")
    contents = collection["x_mitre_contents"]
    members = {member["object_ref"]: member["object_modified"] for member in contents}
    if len(members) != len(contents) or members != {
        key: item["modified"]
        for key, item in objects.items()
        if item["type"] not in ("x-mitre-collection", "marking-definition")
    }:
        raise ValueError("Invalid ICS collection membership")
    return Document(
        domain=DOMAIN,
        profile=PROFILE,
        version=version,
        source_commit=commit,
        source_sha256=source_hash,
        license_sha256=license_hash,
        collection_modified=collection["modified"],
        tactics=normalized_tactics(objects),
        techniques=normalized_techniques(objects),
    )


def published(directory: Path, release_id: str) -> Document:
    version = RELEASES[release_id]
    with (directory / f"ics-{version}.json").open("rb") as stream:
        document = Document.model_validate(
            parse_json(stream.read(MAX_NORMALIZED + 1), MAX_NORMALIZED)
        )
    with (directory / f"ics-{version}.LICENSE.txt").open("rb") as stream:
        license_sha256 = sha256(stream.read(MAX_LICENSE + 1)).hexdigest()
    if (
        document.version != version
        or document.identity != release_id
        or document.license_sha256 != license_sha256
    ):
        raise ValueError("ICS release or license integrity mismatch")
    return document
