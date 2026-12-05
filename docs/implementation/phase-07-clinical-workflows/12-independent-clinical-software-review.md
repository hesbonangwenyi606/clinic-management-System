# Independent clinical software review

A separate engineering reviewer traced admission, transfer, discharge, expiry, dispensing, amendment permissions and patient portal projections. Findings identified the generic ADMITTED mismatch and draft loss on admissions refresh. Both were corrected in the frontend. The reviewer also noted that the care amendment button may be shown to a department writer whose original-author check will be denied.

This is engineering review. Clinical owners still need to approve identity-check procedures, approved unit and reference vocabularies, medication-instruction requirements, critical-result escalation and portal amendment-release policy before live use.

The final review also checked registration permissions, existing chart projections and the isolated conflict test. The admission guidance applies to eligible outpatient visits that the dedicated workflow can promote to inpatient. The advisory duplicate check is not a merge or a database uniqueness rule. A historical amendment button can still be visible to a department writer who is not the original author. The API rejects the action and preserves the record.
