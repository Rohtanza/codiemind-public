"""v0.4 F7: pinned preferences are always selected; without pins selection is unchanged."""
from types import SimpleNamespace

from app.services.preference_scorer import ScoredPreference, select_top


def sp(pid, score):
    return ScoredPreference(preference=SimpleNamespace(id=pid), score=score, relevance=0, importance=0, recency=0)


STORE = [sp("a", 0.9), sp("b", 0.8), sp("c", 0.7), sp("d", 0.6), sp("e", 0.5), sp("f", 0.4), sp("g", 0.1)]


def ids(xs):
    return [x.preference.id for x in xs]


def test_no_pins_is_plain_top_k():
    assert ids(select_top(list(STORE), 5)) == ["a", "b", "c", "d", "e"]
    assert not any(x.pinned for x in select_top(list(STORE), 5))


def test_pin_outside_top_k_is_included_first_and_marked():
    top = select_top([sp(x.preference.id, x.score) for x in STORE], 5, {"g"})
    assert ids(top) == ["g", "a", "b", "c", "d"]
    assert [x.pinned for x in top] == [True, False, False, False, False]


def test_pin_inside_top_k_does_not_duplicate():
    assert ids(select_top([sp(x.preference.id, x.score) for x in STORE], 5, {"b"})) == ["b", "a", "c", "d", "e"]


def test_more_pins_than_slots_keeps_all_pins():
    top = select_top([sp(x.preference.id, x.score) for x in STORE], 2, {"e", "f", "g"})
    assert ids(top) == ["e", "f", "g"]


def test_chat_response_carries_the_score_breakdown():
    """The router must pass the scorer's breakdown through to the client (found missing in the live test)."""
    from app.routers.chat import _build_response
    bd = {"assembled_at": "2026-12-10T00:00:00+00:00", "user_query": "q", "slots": [], "total_tokens": 0, "budget": 1}
    result = {"text": "t", "applied_preference_ids": [], "applied_decision_ids": [], "prompt_breakdown": bd,
              "retrieval": [{"id": "a", "score": 0.7, "relevance": 0.6, "importance": 0.5, "recency": 1.0, "pinned": True}]}
    r = _build_response(result, bd)
    assert r.retrieval[0].id == "a" and r.retrieval[0].pinned is True
