#include <stdio.h>
#define SIZE 5

int stack[SIZE], top = -1;// Insertion
void insertion()
{
    int x;

    if(top == SIZE - 1)
    {
        printf("Stack Overflow\n");
    }  
     else
    {
        printf("Enter element: ");
        scanf("%d", &x);

        top++;
        stack[top] = x;

        printf("Element inserted\n");
    }
}
// Deletion
void deletion()
{
    if(top == -1)
    {
        printf("Stack Underflow\n");
    }
    else
    {
        printf("Deleted element = %d\n", stack[top]);
        top--;
    }
// Display
void display()
{
    int i;

    if(top == -1)
    {
        printf("Stack is Empty\n");
    }
    else
    {
        printf("Stack elements are:\n");

        for(i = top; i >= 0; i--)
        {
            printf("%d\n", stack[i]);
        }
    }
}

// Main function
int main()
{
    int choice;

    do
    {
        printf("\n1. Insertion");
        printf("\n2. Deletion");
        printf("\n3. Display");
        printf("\n4. Exit");

        printf("\nEnter your choice: ");
        scanf("%d", &choice);


        switch(choice)
        {
            case 1:
                insertion();
                break;

            case 2:
                deletion();
                break;

            case 3:
                display();
                break;

            case 4:
                printf("Exit");
                break;
         case 4:
                printf("Exit");
                break;

            default:
                printf("Invalid choice");
        }

    } while(choice != 4);

    return 0;
}include <stdio.h>
#define SIZE 5

int stack[SIZE], top = -1;// Insertion
void insertion()
{
    int x;

    if(top == SIZE - 1)
    {
        printf("Stack Overflow\n");
    }  
     else
    {
        printf("Enter element: ");
        scanf("%d", &x);

        top++;
        stack[top] = x;

        printf("Element inserted\n");
    }
}
// Deletion
void deletion()
{
    if(top == -1)
    {
        printf("Stack Underflow\n");
    }
    else
    {
        printf("Deleted element = %d\n", stack[top]);
        top--;
    }
// Display
void display()
{
    int i;

    if(top == -1)
    {
        printf("Stack is Empty\n");
    }
    else
    {
        printf("Stack elements are:\n");

        for(i = top; i >= 0; i--)
        {
            printf("%d\n", stack[i]);
        }
    }
}

// Main function
int main()
{
    int choice;

    do
    {
        printf("\n1. Insertion");
        printf("\n2. Deletion");
        printf("\n3. Display");
        printf("\n4. Exit");

        printf("\nEnter your choice: ");
        scanf("%d", &choice);


        switch(choice)
        {
            case 1:
                insertion();
                break;

            case 2:
                deletion();
                break;

            case 3:
                display();
                break;

            case 4:
                printf("Exit");
                break;
         case 4:
                printf("Exit");
                break;

            default:
                printf("Invalid choice");
        }

    } while(choice != 4);

    return 0;
}