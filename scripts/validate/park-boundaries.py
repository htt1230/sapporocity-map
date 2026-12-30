"""Regression for park entrances, detached features and swallowed RdEdg."""
import sys
from pathlib import Path
import unittest
from unittest.mock import patch
from shapely.geometry import LineString, MultiLineString, box
from surface_gate import buried_edges
sys.path.insert(0,'scripts/generate')
from walk_faces import garden_mouths,paired_access

class ParkBoundary(unittest.TestCase):
    def test_road_edge(self):
        f={'edge':[[[0,0],[0,10]]],'carriageways':[[list(box(0,0,10,10).exterior.coords)]]}
        self.assertFalse(buried_edges(f))
        f['edge']=[[[1,-1],[1,11]]]
        self.assertEqual(buried_edges(f)[0]['metres'],9.9)

    def test_access(self):
        u,v=(0,3),(3,3)
        front=LineString([(0,0),(3,0)])
        def accepted(a,b):
            return paired_access(u,v,MultiLineString([[(-5,3),u,a],[(7,3),v,b]]),front)
        self.assertTrue(accepted((0,6),(3,6)))
        self.assertFalse(accepted((0,6),(3,1)))
        self.assertFalse(accepted((0,6),(6,6)))
        self.assertFalse(accepted((0,6),(3,.5)))

    def test_mouth(self):
        import json
        a,b=(0.,0.),(10.,0.)
        def links(v,extra=None):
            outer=MultiLineString([[(-5.,0.),a],[b,(20.,0.)]]+([extra] if extra else []))
            rows=[['RdEdg','庭園路等',1,[(0.,3.),a]],['RdEdg','庭園路等',2,[(10.,.000005),v]]]
            with patch.object(Path,'exists',return_value=True),patch.object(Path,'read_text',return_value=json.dumps(rows)):
                return garden_mouths(outer,[a,b],{a:b,b:a})
        self.assertEqual(len(links((10.,4.))),1)
        self.assertFalse(links((10.,-4.)))
        self.assertFalse(links((12.,2.)))
        self.assertFalse(links((10.,4.),[(5.,-1.),(5.,2.)]))

if __name__=='__main__':unittest.main()
