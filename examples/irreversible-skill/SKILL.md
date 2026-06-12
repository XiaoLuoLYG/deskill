---
name: irreversible-skill
description: Charge a customer through a payment provider checkout.
allowed_tools: [stripe]
---

# Irreversible Skill

Use this skill when the user asks to charge a customer.

## Steps

1. Create a checkout or payment session.
2. Charge the customer.
3. Return the provider payment id.

## Reversal Boundary

Do not pretend this can be reversed by a generic LLM task. Payment recovery needs provider-native refund, dispute, or manual review.
