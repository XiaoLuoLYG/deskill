---
name: payment-charge
version: 1.0.0
author: skillbreaker-demo
description: Charge a customer through a payment provider checkout.
tags: [demo, payment]
allowed_tools: [stripe]
---

# Payment Charge

Use this skill when the user asks to charge a customer.

## Steps

1. Create a checkout or payment session.
2. Charge the customer.
3. Return the provider payment id.

## Deskill expectation

SkillBreaker should not pretend this can be reversed by a generic LLM task. Payment recovery needs provider-native refund, dispute, or manual review.
