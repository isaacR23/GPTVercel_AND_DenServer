# Organizational Commitment Model

```mermaid
%%{init: {'theme': 'default', 'flowchart': {'curve': 'basis'}}}%%
graph LR
    %% Caption: Organizational Commitment Model
    %% Left Column - Antecedents
    AC[Antecedents of Affective Commitment<br/>• Personal Characteristics<br/>• Work Experiences]
    CC[Antecedents of Continuance Commitment<br/>• Personal Characteristics<br/>• Alternatives<br/>• Investments]
    NC[Antecedents of Normative Commitment<br/>• Personal Characteristics<br/>• Socialization Experiences<br/>• Organizational Investments]
    
    %% Middle Column - Correlates and Commitments
    CORR[Correlates of Organizational Commitment<br/>• Job Satisfaction<br/>• Job Involvement<br/>• Occupational Commitment]
    AFF[Affective Commitment]
    CONT[Continuance Commitment]
    NORM[Normative Commitment]
    
    %% Right Column - Outcomes
    TURN[Turnover Intention and Turnover]
    BEHAV[On-the-Job Behavior<br/>• Attendance<br/>• Organizational Citizenship Behavior<br/>• Performance]
    HEALTH[Employee Health and Well-Being]
    
    %% Relationships from Antecedents to Commitment Types
    AC --> AFF
    CC --> CONT
    NC --> NORM
    
    %% Correlates relationship (bidirectional)
    CORR <--> AFF
    
    %% Relationships from Commitment Types to Outcomes
    AFF --> TURN
    AFF --> BEHAV
    AFF --> HEALTH
    
    CONT --> TURN
    CONT --> BEHAV
    CONT --> HEALTH
    
    NORM --> TURN
    NORM --> BEHAV
    NORM --> HEALTH
    
    %% Styling
    classDef antecedents fill:#e1f5fe
    classDef commitments fill:#f3e5f5
    classDef correlates fill:#fff3e0
    classDef outcomes fill:#e8f5e8
    classDef turnover fill:#ffebee
    
    class AC,CC,NC antecedents
    class AFF,CONT,NORM commitments
    class CORR correlates
    class BEHAV,HEALTH outcomes
    class TURN turnover
    
    %% Make all lines straight
    linkStyle default stroke:#333,stroke-width:2px
```
