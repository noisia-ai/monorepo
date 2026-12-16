import json
import unittest
from compare import rows, compare


class Tests(unittest.TestCase):
    def test_no_reuse_or_source_data(self):
        case = {"nombre":"Identidad Tiempo", "dirección":"impulso","capa":"psicológica","quote":"secret"}
        reference = rows([case,dict(case,nombre="Tiempo de viaje"),dict(case,nombre="Duda")])
        result = rows({"output":{"motives":[{"wording":{"es":{"name":case["nombre"]}},
            "layer":"psychological", "mentions_with_trigger_signal":30,"mentions_with_barrier_signal":1}]}})
        summary, samples = compare(reference,result,123,redact=["Identidad"])
        self.assertEqual(summary["found"],1)
        self.assertEqual(summary["matched"],{"direction":1,"layer":1})
        self.assertEqual(len(samples),3)
        for hidden in ("secret","Identidad","reference","answer_key"):
            self.assertNotIn(hidden,json.dumps(samples))
        self.assertEqual(samples,compare(reference,result,123,redact=["Identidad"])[1])

    def test_manual_override(self):
        data = rows([{"name":"Sample","direction":"barrier","layer":"social"}])
        self.assertEqual(compare(data,data,42,overrides={"0":None})[0]["found"],0)
        with self.assertRaises(ValueError):
            compare(data,data,42,overrides={"0":1})


if __name__ == "__main__":
    unittest.main()
