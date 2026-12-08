Memory loading tests now prove that removing a captured tool or changing its
definition refuses access, even when a later check matches the new catalogue.
Append-hook comments explain why the tests change access after saving the
Memory record and before confirmation. Runtime behaviour is unchanged.
